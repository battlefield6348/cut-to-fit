import { Application, Container, Graphics, TilingSprite, UPDATE_PRIORITY } from 'pixi.js'
import { penHandle, rotateHandle } from '../game/controller'
import { emit, onGameEvent, type GameEvent } from '../game/events'
import { finishMerge, useGame, type GameState } from '../game/store'
import { flatten } from '../geometry/primitives'
import { bounds, makeRegion, transformRegion, type Region } from '../geometry/region'
import { add, lerp, scale, vec, wrapAngle, type Pose, type Vec } from '../geometry/vec'
import type { Level } from '../level/types'
import type { Piece } from '../tools/drawing'
import { arcFrom, dashPath, drawPipe, drawStroke, fillRegion, px, strokePath, strokeRegion, U } from './draw'
import { Loupe } from './loupe'
import { createTextures, type Textures } from './textures'
import { createPencil, createRuler, drawCompass } from './toolViews'

const shifted = (r: Region, dx: number, dy: number) => transformRegion(r, { pos: vec(dx, dy), rot: 0 })
const applyPose = (c: Container, pose: Pose) => {
  c.position.set(px(pose.pos.x), px(pose.pos.y))
  c.rotation = pose.rot
}

interface PieceView { root: Container; body: Graphics; ink: Graphics; piece: Piece; inkZoom: number }

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 訂閱遊戲狀態並繪製；不含任何幾何判定或規則。 */
export class Renderer {
  private world = new Container()
  private bench!: TilingSprite
  private scene = new Container()
  private benchInk = new Graphics()
  private pieceLayer = new Container()
  /** 合併時管線畫在木條之上；作圖時只留在底圖，避免遮住輔助線。 */
  private pipe = new Graphics()
  private overlay = new Graphics()
  private toolLayer = new Container()
  private ruler = createRuler()
  private compass = new Graphics()
  private preview = new Graphics()
  private fx = new Container()
  private pencil = createPencil()
  private loupe: Loupe | null = null
  private views = new Map<number, PieceView>()
  private animations = new Set<(dt: number) => boolean>()
  private last: GameState | null = null
  private pointer: Vec | null = null
  private cleanup: (() => void)[] = []

  private constructor(private app: Application, private textures: Textures) {}

  static async create(canvas: HTMLCanvasElement): Promise<Renderer> {
    const app = new Application()
    await app.init({ canvas, antialias: true, autoDensity: true, resolution: Math.min(2, devicePixelRatio), background: 0xe6d3b8 })
    const r = new Renderer(app, createTextures())
    r.mount()
    return r
  }

  private mount() {
    this.bench = new TilingSprite({ texture: this.textures.bench, width: 10, height: 10 })
    this.toolLayer.addChild(this.ruler, this.compass)
    this.world.addChild(this.scene, this.benchInk, this.pieceLayer, this.pipe, this.fx, this.overlay, this.toolLayer, this.preview)
    this.app.stage.addChild(this.bench, this.world, this.pencil)
    this.app.ticker.add((t) => this.frame(t.deltaMS))
    // 需在主畫面畫完之後才能擷取
    this.app.ticker.add(() => this.syncLoupe(), undefined, UPDATE_PRIORITY.UTILITY)
    this.cleanup.push(onGameEvent((e) => this.onEvent(e)))
  }

  destroy() {
    this.cleanup.forEach((f) => f())
    this.loupe?.destroy()
    this.app.destroy(false, { children: true, texture: true })
  }

  /** 鉛筆跟隨游標；離開畫布時為 null。 */
  setPointer(p: Vec | null) {
    this.pointer = p
  }

  private syncLoupe() {
    const { lens, view, viewport } = useGame.getState()
    if (!lens) return this.loupe?.hide()
    this.loupe ??= new Loupe(this.app.canvas)
    const screen = (p: Vec) => vec((p.x - view.x) * view.zoom, (p.y - view.y) * view.zoom)
    this.loupe.show(screen(lens), screen(this.pointer ?? lens), viewport)
  }

  private frame(dt: number) {
    const s = useGame.getState()
    if (s !== this.last) this.sync(s, this.last)
    this.last = s
    this.syncPencil(s)
    for (const step of this.animations) if (!step(dt)) this.animations.delete(step)
  }

  private sync(s: GameState, prev: GameState | null) {
    const changed = (...keys: (keyof GameState)[]) => !prev || keys.some((k) => s[k] !== prev[k])
    const zoomed = !prev || s.view.zoom !== prev.view.zoom
    if (changed('viewport')) this.app.renderer.resize(s.viewport.w, s.viewport.h)
    if (changed('view', 'viewport')) this.syncView(s)
    if (changed('level')) this.drawScene(s.level)
    if (changed('doc') || zoomed) {
      this.benchInk.clear()
      for (const k of s.doc.bench) drawStroke(this.benchInk, k.geom, k.kind, s.view.zoom)
      this.syncPieces(s)
    }
    if (changed('ruler')) applyPose(this.ruler, s.ruler)
    if (changed('compass', 'tool', 'compassMode') || zoomed) {
      const active = s.tool === 'compass'
      drawCompass(this.compass, s.compass, penHandle(s.compass, s.view.zoom), active, active && s.compassMode === 'arc', s.view.zoom)
    }
    if (changed('faces', 'outcome', 'tool', 'merging')) this.toolLayer.alpha = s.faces || s.outcome || s.merging ? 0.12 : s.tool === 'hand' ? 0.9 : 1
    if (changed('merging', 'outcome')) this.pipe.visible = s.merging || !!s.outcome
    if (changed('faces', 'outcome', 'doc', 'selected') || zoomed) this.drawOverlay(s)
    if (changed('preview', 'snapMark', 'pencilMode') || zoomed) this.drawPreview(s)
  }

  private syncView({ view, viewport }: GameState) {
    this.world.scale.set(view.zoom / U)
    this.world.position.set(-view.x * view.zoom, -view.y * view.zoom)
    this.bench.width = viewport.w
    this.bench.height = viewport.h
    this.bench.tileScale.set(view.zoom / 34)
    this.bench.tilePosition.set(-view.x * view.zoom, -view.y * view.zoom)
  }

  private drawScene(level: Level) {
    this.scene.removeChildren().forEach((c) => c.destroy())
    const g = new Graphics()
    this.scene.addChild(g)
    // 左右兩面牆，受光不同
    for (const [i, w] of level.walls.entries()) {
      fillRegion(g, w, { color: i ? 0xc3cacb : 0xf4f0ec })
      strokeRegion(g, w, { width: 1.5, color: 0x8d8f8e })
    }
    // 合併位置的放樣圖；接縫只是參考切法，因此畫成虛線
    fillRegion(g, level.target, { texture: this.textures.floor })
    for (const c of level.outline) strokePath(g, flatten(c), { width: 1.6, color: 0x3c342c, alpha: 0.75 })
    for (const c of level.joint) dashPath(g, flatten(c), { width: 2, color: 0x7a4a26, alpha: 0.9 }, 0.22, 0.13)
    if (level.pipe) strokePath(g, flatten(level.pipe), { width: 2, color: 0x7a4a26, alpha: 0.9 })
    this.pipe.clear()
    if (level.pipe) for (const layer of [g, this.pipe]) drawPipe(layer, level.pipe)
  }

  private syncPieces({ doc, view }: GameState) {
    const alive = new Set(doc.pieces.map((p) => p.id))
    for (const [id, v] of this.views) {
      if (alive.has(id)) continue
      v.root.destroy({ children: true })
      this.views.delete(id)
    }
    doc.pieces.forEach((piece, z) => {
      let v = this.views.get(piece.id)
      if (!v) {
        const [root, body, ink] = [new Container(), new Graphics(), new Graphics()]
        root.addChild(body, ink)
        this.pieceLayer.addChild(root)
        v = { root, body, ink, piece: { ...piece, region: [], strokes: [] }, inkZoom: 0 }
        this.views.set(piece.id, v)
      }
      if (v.piece.region !== piece.region || v.piece.pose.rot !== piece.pose.rot) this.drawBody(v.body, piece)
      if (v.piece.strokes !== piece.strokes || v.inkZoom !== view.zoom) {
        v.ink.clear()
        for (const s of piece.strokes) drawStroke(v.ink, s.geom, s.kind, view.zoom)
      }
      v.piece = piece
      v.inkZoom = view.zoom
      v.root.zIndex = z
      applyPose(v.root, piece.pose)
    })
    this.pieceLayer.sortableChildren = true
  }

  private drawBody(g: Graphics, { region, pose, board }: Piece) {
    g.clear()
    // 陰影方向固定於世界座標，需抵銷材料自身旋轉
    const local = (dx: number, dy: number) => {
      const [c, s] = [Math.cos(-pose.rot), Math.sin(-pose.rot)]
      return shifted(region, dx * c - dy * s, dx * s + dy * c)
    }
    for (let i = 4; i > 0; i--) fillRegion(g, local(i * 0.05, i * 0.07), { color: 0x2b2017, alpha: 0.07 })
    fillRegion(g, local(0.03, 0.07), { color: board ? 0x6f4526 : 0xa06a35 })
    fillRegion(g, region, { texture: this.textures.boards[board % 2] })
    strokeRegion(g, region, { width: 1.2, color: 0x6b4423, alpha: 0.9 })
  }

  private drawOverlay({ faces, outcome, doc, selected, view }: GameState) {
    const g = this.overlay
    g.clear()
    const unit = U / view.zoom
    if (faces) {
      for (const f of faces) {
        const pose = doc.pieces.find((p) => p.id === f.pieceId)?.pose
        if (!pose) continue
        const region = transformRegion(f.region, pose)
        fillRegion(g, region, f.keep ? { color: 0x3f8a5c, alpha: 0.42 } : { color: 0x2b211a, alpha: 0.38 })
        strokeRegion(g, region, { width: 2 * unit, color: f.keep ? 0x2c6b45 : 0xfff3d6 })
      }
      return
    }
    if (outcome) {
      fillRegion(g, outcome.gap, { color: 0xd1382a, alpha: 0.45 })
      fillRegion(g, outcome.contact, { color: 0xf0a020, alpha: 0.95 })
      strokeRegion(g, outcome.contact, { width: 2 * unit, color: 0xf0a020 })
      return
    }
    const piece = doc.pieces.find((p) => p.id === selected)
    if (!piece) return
    strokeRegion(g, transformRegion(piece.region, piece.pose), { width: 2 * unit, color: 0x46705a })
    const h = rotateHandle(piece, view.zoom)
    const [x, y] = [px(h.x), px(h.y)]
    g.moveTo(x, y).lineTo(x, y + 30 * unit).stroke({ width: 1.5 * unit, color: 0x46705a })
    g.circle(x, y, 13 * unit).fill(0xfaf3e3).stroke({ width: 2 * unit, color: 0x46705a })
    arcFrom(g, x, y, 6.5 * unit, -2.4, 1.6).stroke({ width: 2 * unit, color: 0x46705a })
    g.poly([-4, 11, -3.5, 3, 3.5, 7].map((v, i) => (i % 2 ? y : x) + v * unit)).fill(0x46705a)
  }

  private drawPreview({ preview, snapMark, pencilMode, tool, view }: GameState) {
    const g = this.preview
    g.clear()
    const kind = tool === 'pencil' && pencilMode === 'cut' ? 'cut' : 'aux'
    for (const p of preview) drawStroke(g, p, kind, view.zoom)
    if (!snapMark) return
    const unit = U / view.zoom
    g.circle(px(snapMark.x), px(snapMark.y), 7 * unit).stroke({ width: 2 * unit, color: 0x2e8b57 })
    g.circle(px(snapMark.x), px(snapMark.y), 1.8 * unit).fill(0x2e8b57)
  }

  private syncPencil(s: GameState) {
    const p = s.snapMark ?? this.pointer
    this.pencil.visible = s.tool === 'pencil' && !s.faces && !s.outcome && this.pointer !== null
    if (!this.pencil.visible || !p) return
    this.pencil.position.set((p.x - s.view.x) * s.view.zoom, (p.y - s.view.y) * s.view.zoom)
    this.pencil.rotation = s.pencilMode === 'erase' ? Math.PI : 0
    // 橡皮擦在筆的另一端：翻轉後讓筆尾對準游標
    this.pencil.pivot.set(s.pencilMode === 'erase' ? 152 : 0, s.pencilMode === 'erase' ? -173 : 0)
  }

  // ── 動畫 ─────────────────────────────

  private onEvent(e: GameEvent) {
    if (e.type === 'merging') return reducedMotion() ? finishMerge() : this.mergePieces(e.from, e.jammed)
    if (reducedMotion()) return
    if (e.type === 'cut') e.offcuts.forEach((o) => this.dropOffcut(o.region, o.board))
    if (e.type === 'submitted' && e.grade === 'S') this.glow(useGame.getState().level.target)
  }

  private animate(ms: number, step: (t: number) => void, done: () => void) {
    let elapsed = 0
    this.animations.add((dt) => {
      elapsed += dt
      step(Math.min(1, elapsed / ms))
      if (elapsed < ms) return true
      done()
      return false
    })
  }

  /** 先退到滑入方向的外側並轉正，再滑向中間咬合；牆角關卡全程貼著牆面。卡住時撞上後彈開一點，再頂在一起。 */
  private mergePieces(from: Map<number, Pose>, jammed: boolean) {
    const { doc, level } = useGame.getState()
    const APART = 4
    const TURN = 0.4
    const moves = doc.pieces.flatMap((p) => {
      const start = from.get(p.id)
      const { entry } = level.boards[p.board]
      return start ? [{ id: p.id, start, home: p.pose, entry, side: add(p.pose.pos, scale(entry, APART)) }] : []
    })
    const recoil = () => {
      emit({ type: 'bumped' })
      this.animate(420, (t) => {
        if (!useGame.getState().merging) return
        const bounce = 0.35 * Math.abs(Math.sin(t * Math.PI * 2)) * (1 - t) ** 1.5
        for (const { id, home, entry } of moves) {
          const view = this.views.get(id)
          if (view) applyPose(view.root, { ...home, pos: add(home.pos, scale(entry, bounce)) })
        }
      }, finishMerge)
    }
    this.animate(1700, (t) => {
      if (!useGame.getState().merging) return // 途中重置或離開關卡
      const align = Math.min(1, t / TURN)
      const settle = align * align * (3 - 2 * align)
      const slide = Math.max(0, (t - TURN) / (1 - TURN)) ** 3
      for (const { id, start, home, side } of moves) {
        const view = this.views.get(id)
        if (!view) continue
        applyPose(view.root, {
          pos: slide ? lerp(side, home.pos, slide) : lerp(start.pos, side, settle),
          rot: start.rot + wrapAngle(home.rot - start.rot) * settle,
        })
      }
    }, jammed ? recoil : finishMerge)
  }

  private dropOffcut(region: Region, board: number) {
    const g = new Graphics()
    fillRegion(g, region, { texture: this.textures.boards[board % 2] })
    strokeRegion(g, region, { width: 1.2, color: 0x6b4423 })
    const box = bounds(region.flat())
    const center = add(box.min, vec((box.max.x - box.min.x) / 2, (box.max.y - box.min.y) / 2))
    g.pivot.set(px(center.x), px(center.y))
    this.fx.addChild(g)
    const drift = (Math.random() - 0.5) * 0.3
    this.animate(750, (t) => {
      const ease = 1 - (1 - t) ** 3
      g.position.set(px(center.x + ease * 0.9), px(center.y + ease * 1.8))
      g.rotation = drift * ease
      g.alpha = 1 - t ** 2
    }, () => g.destroy())
  }

  private glow(target: Region) {
    const g = new Graphics()
    strokeRegion(g, target, { width: 9, color: 0xffd36b })
    fillRegion(g, makeRegion(target[0], target.slice(1)), { color: 0xffe7a3, alpha: 0.5 })
    this.fx.addChild(g)
    this.animate(1600, (t) => { g.alpha = Math.sin(t * Math.PI) }, () => g.destroy())
  }
}
