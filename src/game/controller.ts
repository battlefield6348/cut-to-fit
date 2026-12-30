import { ramerDouglasPeuckerD } from 'clipper2-ts'
import { circle, line, type Arc, type Geom } from '../geometry/primitives'
import { add, angleOf, dist, polar, sub, toLocal, toWorld, wrapAngle, type Pose, type Vec } from '../geometry/vec'
import {
  advanceTrace, compassHead, compassTip, hitCompass, locate, openTo, pointAtLength, sweepTo, traceCurves, type Compass, type Trace,
} from '../tools/compass'
import { addStroke, eraseStroke, pickStroke, pieceAt, toggleCut, type Doc, type Piece } from '../tools/drawing'
import { anchorsFor, snapMove, snapRotate, type Anchors } from '../tools/placement'
import { alongEdge, edgePoint, hitRuler, moveRuler, rotateRuler, RULER_LENGTH, RULER_WIDTH, slideRuler, snapAlongEdge, type Ruler } from '../tools/ruler'
import { NO_SNAP, snapPoint, snapSet } from '../tools/snapping'
import { emit } from './events'
import { commit, panBy, selectTool, toast, toggleFace, useGame } from './store'

const { getState: get, setState: set } = useGame

/** 皆以螢幕像素定義，再依縮放換算為公分。 */
const SNAP_PX = 12
const GRAB_PX = 16
const CLICK_PX = 4
/** 手指比游標粗，抓取與點擊的容許範圍較大。 */
const TOUCH = { grab: 26, click: 9 }
/** 畫弧鈕在筆腳外側的距離。 */
const PEN_PX = 40
export const HANDLE_PX = 34

interface Modifiers { shift: boolean; touch?: boolean }

type Drag =
  | { kind: 'pan' }
  | { kind: 'move'; piece: Piece; offset: Vec; anchors: Anchors; from: Doc }
  | { kind: 'turn'; piece: Piece; pivot: Vec; last: number; turn: number; anchors: Anchors; from: Doc }
  | { kind: 'ruler-move'; offset: Vec }
  | { kind: 'ruler-turn'; origin: Ruler; pivot: Vec; grabbed: Vec }
  | { kind: 'compass-move'; offset: Vec }
  | { kind: 'compass-open'; offset: Vec }
  /** lead：按下處相對筆腳的角度差。 */
  | { kind: 'arc'; arc: Arc; lead: number }
  | { kind: 'trace'; trace: Trace; offset: Vec; grabbed: Vec }
  | { kind: 'edge-line'; from: number; to: number }
  | { kind: 'freehand'; pts: Vec[]; start: Vec }
  | { kind: 'tap' }

let drag: Drag | null = null
/** 目前這次按壓：未移動就放開視為點擊。工具的原始位置供中斷時還原。 */
let press: { at: Vec; travel: number; moved: boolean; touch: boolean; onTap: (() => void) | null; ruler: Ruler; compass: Compass } | null = null
/** 最近一次貼齊的角，作為旋轉材料的軸心。 */
let pinned: { pieceId: number; at: Vec } | null = null

const cm = (px: number) => px / get().view.zoom
const grab = () => cm(press?.touch ? TOUCH.grab : GRAB_PX)
const clickRange = () => (press?.touch ? TOUCH.click : CLICK_PX)
const snapping = () => {
  const { level, doc, saved } = get()
  return saved.settings.snap ? snapSet(level, doc) : NO_SNAP
}

function snap(p: Vec): Vec {
  const s = snapPoint(snapping(), p, cm(SNAP_PX))
  markSnap(s.kind === 'none' ? null : s.p)
  return s.p
}

function markSnap(p: Vec | null) {
  const before = get().snapMark
  if (p && !(before && dist(before, p) < 1e-6)) emit({ type: 'snapped' })
  if (p !== before) set({ snapMark: p })
}

function draw(geoms: Geom[], kind: 'aux' | 'cut') {
  const { doc } = get()
  const next = geoms.reduce((d, g) => addStroke(d, g, kind), doc)
  commit({ ...next, draws: doc.draws + 1 }) // 一次操作畫出的多段輪廓只計一次作圖
  set({ preview: [] })
  emit({ type: 'drawn' })
}

/** 材料旋轉把手的位置：外接框上緣外側。 */
export function rotateHandle(piece: Piece, zoom: number): Vec {
  const pts = piece.region.flat().map((p) => toWorld(piece.pose, p))
  const top = Math.min(...pts.map((p) => p.y))
  const xs = pts.map((p) => p.x)
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: top - HANDLE_PX / zoom }
}

const pieceCenter = (piece: Piece): Vec => {
  const pts = piece.region.flat().map((p) => toWorld(piece.pose, p))
  const [xs, ys] = [pts.map((p) => p.x), pts.map((p) => p.y)]
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
}

// ── 指標事件（皆為世界座標） ──────────────────────

/** 碰到什麼就操作什麼；只有鉛筆需要先選取，因為它能畫在任何地方。 */
export function pointerDown(p: Vec, mods: Modifiers = { shift: false }) {
  const { tool, faces, outcome, merging, ruler, compass } = get()
  press = { at: p, travel: 0, moved: false, touch: !!mods.touch, onTap: null, ruler, compass }
  if (merging) drag = { kind: 'tap' }
  else if (outcome) drag = { kind: 'pan' }
  else if (faces) {
    press.onTap = () => toggleFace(p)
    drag = { kind: 'pan' }
  } else if (tool === 'pencil') drag = pencilDown(p)
  else {
    press.onTap = () => tapStroke(p, mods.shift)
    drag = grabTool(p) ?? grabPiece(p) ?? { kind: 'pan' }
  }
  if (drag.kind === 'freehand') focusLens(p)
}

/** 點一下畫好的線，切換是否作為裁切線；點空白處則取消選取。 */
function tapStroke(p: Vec, whole: boolean) {
  const next = toggleCut(get().doc, p, grab(), whole)
  if (next) {
    commit(next)
    emit({ type: 'drawn' })
  } else if (drag?.kind === 'pan') {
    selectTool('hand')
    set({ selected: null })
  }
}

/** 兩件工具重疊時，優先抓取最近使用的那一件。 */
function grabTool(p: Vec): Drag | null {
  if (get().tool === 'ruler') return grabRuler(p) ?? grabCompass(p)
  return grabCompass(p) ?? grabRuler(p)
}

/** 畫弧鈕：位於筆腳外側，拖曳即以目前開口畫弧。 */
export const penHandle = (c: Compass, zoom: number): Vec => add(compassTip(c), polar(c.angle, PEN_PX / zoom))

const onPen = (p: Vec) => {
  const { compass, view } = get()
  const d = dist(p, penHandle(compass, view.zoom))
  return d < grab() && d < dist(p, compassTip(compass))
}

function startPen(p: Vec): Drag {
  const { compass, compassMode } = get()
  if (compassMode === 'trace') return startTrace(compass, p)
  return startArc(compass, wrapAngle(angleOf(sub(p, compass.needle)) - compass.angle))
}

function grabCompass(p: Vec): Drag | null {
  const { compass, compassMode, tool } = get()
  const use = (d: Drag) => {
    if (tool !== 'compass') selectTool('compass')
    return d
  }
  if (onPen(p)) return use(startPen(p))
  const part = hitCompass(compass, p, grab())
  if (part === 'tip') return use({ kind: 'compass-open', offset: sub(compassTip(compass), p) })
  if (part) return use({ kind: 'compass-move', offset: sub(compass.needle, p) })
  // 使用圓規時，也能從虛線圓周任一處下筆
  const onRim = Math.abs(dist(p, compass.needle) - compass.r) < cm(CLICK_PX * 2)
  if (tool !== 'compass' || compassMode !== 'arc' || !onRim) return null
  return startArc({ ...compass, angle: angleOf(sub(p, compass.needle)) }, 0)
}

/** 靠近作圖邊的刻度位置；尺身內側只取一小條，其餘留給移動。 */
function nearEdge(p: Vec): number | null {
  const { ruler } = get()
  return toLocal(ruler, p).y > RULER_WIDTH * 0.3 ? null : alongEdge(ruler, p, grab())
}

function startEdge(t: number): Drag {
  const from = snapEdge(get().ruler, t)
  return { kind: 'edge-line', from, to: from }
}

function grabRuler(p: Vec): Drag | null {
  const t = nearEdge(p)
  const held = t === null ? holdRuler(p) : null
  if (t === null && !held) return null
  if (get().tool !== 'ruler') selectTool('ruler')
  return held ?? startEdge(t!)
}

function holdRuler(p: Vec): Drag | null {
  const { ruler } = get()
  const hit = hitRuler(ruler, p, press?.touch ? cm(TOUCH.grab) : 0)
  if (!hit) return null
  // 尺身底下的線被遮住，點擊尺身不應改到它
  if (press) press.onTap = null
  if (hit === 'body') return { kind: 'ruler-move', offset: sub(ruler.pos, p) }
  const opposite = edgePoint(ruler, hit === 'start' ? RULER_LENGTH : 0)
  const pivot = ruler.pin && dist(ruler.pin, p) > 1.5 ? ruler.pin : opposite
  return { kind: 'ruler-turn', origin: ruler, pivot, grabbed: p }
}

const startArc = (c: Compass, lead: number): Drag => ({ kind: 'arc', lead, arc: { t: 'arc', c: c.needle, r: c.r, start: c.angle, sweep: 0 } })

function startTrace(c: Compass, p: Vec): Drag {
  const { level } = get()
  const loops = [...level.zones.map((z) => z.cut), level.outline]
  const best = loops.map((loop) => ({ loop, ...locate(loop, c.needle) })).reduce((a, b) => (b.d < a.d ? b : a))
  if (best.d > cm(SNAP_PX) || !snapSet(level, get().doc).visible(c.needle)) {
    toast('轉印前，請先把圓規的針腳放在看得見的放樣圖輪廓上。')
    return { kind: 'tap' }
  }
  const needle = pointAtLength(best.loop, best.s)
  set({ compass: { ...c, needle } })
  return { kind: 'trace', trace: { loop: best.loop, start: best.s, at: best.s }, offset: sub(compassTip(c), c.needle), grabbed: sub(p, compassTip(c)) }
}

function grabPiece(p: Vec): Drag | null {
  const { doc, selected, level, view, tool } = get()
  const current = doc.pieces.find((q) => q.id === selected)
  if (current && dist(p, rotateHandle(current, view.zoom)) < grab()) {
    if (press) press.onTap = null
    const pivot = pinned?.pieceId === current.id ? pinned.at : pieceCenter(current)
    return { kind: 'turn', piece: current, pivot, last: angleOf(sub(p, pivot)), turn: 0, anchors: anchorsFor(level, doc, current), from: doc }
  }
  const piece = pieceAt(doc, p)
  if (!piece) return null
  if (tool !== 'hand') selectTool('hand')
  set({ selected: piece.id })
  // 拿起的材料移到最上層
  const raised = { ...doc, pieces: [...doc.pieces.filter((q) => q.id !== piece.id), piece] }
  return { kind: 'move', piece, offset: sub(piece.pose.pos, p), anchors: anchorsFor(level, raised, piece), from: doc }
}

function pencilDown(p: Vec): Drag {
  const { pencilMode, compass, doc } = get()
  if (pencilMode === 'erase') {
    press!.onTap = () => {
      const hit = pickStroke(doc, p, grab())
      if (hit) commit(eraseStroke(doc, hit))
    }
    return { kind: 'pan' }
  }
  const t = nearEdge(p)
  if (t !== null) return startEdge(t)
  // 握著鉛筆也能直接挪動尺身與圓規；針腳與筆腳附近常要作記號，因此不攔截
  if (dist(p, compassHead(compass)) < Math.max(1, grab())) return { kind: 'compass-move', offset: sub(compass.needle, p) }
  if (onPen(p)) return startPen(p)
  return holdRuler(p) ?? { kind: 'freehand', pts: [snap(p)], start: p }
}

/** 正在操作的位置；手指會遮住它，由渲染層以放大鏡顯示。 */
function focusLens(p: Vec | null) {
  if (press?.touch) set({ lens: p })
}

function lensAt(p: Vec): Vec | null {
  const { ruler, compass, snapMark } = get()
  switch (drag?.kind) {
    case 'ruler-move': return snapMark ?? edgePoint(ruler, alongEdge(ruler, p, Infinity)!)
    case 'ruler-turn': return snapMark ?? edgePoint(ruler, toLocal(ruler, drag.pivot).x > RULER_LENGTH / 2 ? 0 : RULER_LENGTH)
    case 'compass-move': return compass.needle
    case 'compass-open':
    case 'arc':
    case 'trace': return compassTip(compass)
    case 'edge-line': return edgePoint(ruler, drag.to)
    case 'freehand': return snapMark ?? p
    default: return snapMark
  }
}

function snapEdge(ruler: Ruler, t: number): number {
  const s = snapAlongEdge(ruler, t, snapping().points, cm(SNAP_PX))
  markSnap(s.snapped ? edgePoint(ruler, s.t) : null)
  return s.t
}

export function pointerMove(p: Vec, screenDelta: Vec, mods: Modifiers = { shift: false }) {
  if (!drag || !press) return hover(p)
  if (!press.moved) {
    // 點擊時的輕微晃動不算拖曳
    press.travel += Math.hypot(screenDelta.x, screenDelta.y)
    if (Math.max(press.travel, dist(p, press.at) * get().view.zoom) < clickRange()) return
    press.moved = true
  }
  dragTo(p, screenDelta, mods)
  if (drag.kind !== 'pan' && drag.kind !== 'tap') focusLens(lensAt(p))
}

function dragTo(p: Vec, screenDelta: Vec, mods: Modifiers) {
  if (!drag) return
  const { ruler, compass, saved } = get()
  const snapOn = saved.settings.snap
  switch (drag.kind) {
    case 'tap': return
    case 'pan': return panBy(screenDelta.x, screenDelta.y)
    case 'move': {
      const pos = add(p, drag.offset)
      const free = { pose: { ...drag.piece.pose, pos }, pin: null }
      const { pose, pin } = snapOn ? snapMove(drag.piece, pos, drag.anchors, cm(SNAP_PX)) : free
      pinned = pin && { pieceId: drag.piece.id, at: pin }
      markSnap(pin)
      return placePiece(drag.from, drag.piece, pose)
    }
    case 'turn': {
      // 逐次累加，讓材料可以連續轉超過半圈
      const now = angleOf(sub(p, drag.pivot))
      drag.turn += wrapAngle(now - drag.last)
      drag.last = now
      return placePiece(drag.from, drag.piece, snapRotate(drag.piece, drag.pivot, drag.turn, drag.anchors, snapOn))
    }
    case 'ruler-move': {
      const pos = add(p, drag.offset)
      const next = mods.shift ? slideRuler(ruler, pos) : moveRuler(ruler, pos, snapping().points, cm(SNAP_PX))
      markSnap(mods.shift ? null : next.pin)
      return set({ ruler: next })
    }
    case 'ruler-turn': {
      const turned = rotateRuler(drag.origin, drag.pivot, drag.grabbed, p, snapping().points, cm(SNAP_PX))
      markSnap(turned.aligned)
      return set({ ruler: turned.ruler })
    }
    case 'compass-move':
      return set({ compass: { ...compass, needle: snap(add(p, drag.offset)) } })
    case 'compass-open':
      return set({ compass: openTo(compass, snap(add(p, drag.offset))) })
    case 'arc':
      drag.arc = sweepTo(drag.arc, add(drag.arc.c, polar(angleOf(sub(p, drag.arc.c)) - drag.lead)))
      return set({ compass: { ...compass, angle: drag.arc.start + drag.arc.sweep }, preview: [drag.arc] })
    case 'trace': {
      const next = advanceTrace(drag.trace, sub(sub(p, drag.grabbed), drag.offset))
      const needle = pointAtLength(next.loop, next.at)
      if (!snapSet(get().level, get().doc).visible(needle)) return
      drag.trace = next
      return set({ compass: { ...compass, needle }, preview: traceCurves(next, drag.offset) })
    }
    case 'edge-line':
      drag.to = snapEdge(ruler, alongEdge(ruler, p, Infinity)!)
      return set({ preview: [line(edgePoint(ruler, drag.from), edgePoint(ruler, drag.to))] })
    case 'freehand':
      if (dist(p, drag.pts[drag.pts.length - 1]) > cm(2)) drag.pts = [...drag.pts, p]
      return set({ preview: [{ t: 'path', pts: drag.pts }] })
  }
}

/** 未按下時顯示鉛筆將吸附到的位置。 */
function hover(p: Vec) {
  const { tool, pencilMode, ruler, faces, outcome } = get()
  if (faces || outcome) return
  const t = tool === 'pencil' && pencilMode === 'erase' ? null : nearEdge(p)
  // 沒握鉛筆時，只有尺邊能下筆
  if (t === null && (tool !== 'pencil' || pencilMode === 'erase')) {
    if (get().snapMark) set({ snapMark: null })
    return
  }
  const s = t === null ? snapPoint(snapping(), p, cm(SNAP_PX)) : null
  const edge = t === null ? null : snapAlongEdge(ruler, t, snapping().points, cm(SNAP_PX))
  const mark = edge ? (edge.snapped ? edgePoint(ruler, edge.t) : null) : s!.kind === 'none' ? null : s!.p
  if (mark !== get().snapMark) set({ snapMark: mark })
}

function placePiece(from: Doc, piece: Piece, pose: Pose) {
  set({ doc: { ...from, pieces: [...from.pieces.filter((q) => q.id !== piece.id), { ...piece, pose }] } })
}

export function pointerUp(p: Vec) {
  const done = drag
  const { pencilMode, tool, doc } = get()
  const kind = tool === 'pencil' && pencilMode === 'cut' ? 'cut' : 'aux'
  const tapped = press && !press.moved && press.onTap
  if (tapped) tapped()
  drag = null
  if (done && !tapped) finish(done, p, kind, doc)
  press = null
  set({ preview: [], snapMark: null, lens: null })
}

function finish(done: Drag, p: Vec, kind: 'aux' | 'cut', doc: Doc) {
  switch (done.kind) {
    case 'move':
    case 'turn':
      if (doc !== done.from) commit(doc, done.from)
      break
    case 'arc':
      if (Math.abs(done.arc.sweep) * done.arc.r > 0.05) draw([done.arc], 'aux')
      break
    case 'trace':
      if (Math.abs(done.trace.at - done.trace.start) > 0.05) draw(traceCurves(done.trace, done.offset), 'aux')
      break
    case 'edge-line': {
      if (!press?.moved && get().tool !== 'pencil') break
      const [a, b] = [edgePoint(get().ruler, done.from), edgePoint(get().ruler, done.to)]
      draw([dist(a, b) < cm(clickRange()) ? { t: 'mark', p: a } : line(a, b)], kind)
      break
    }
    case 'freehand': {
      const length = done.pts.slice(1).reduce((s, q, i) => s + dist(q, done.pts[i]), 0)
      if (length < cm(clickRange()) && dist(p, done.start) < cm(clickRange())) draw([{ t: 'mark', p: done.pts[0] }], kind)
      else draw([{ t: 'path', pts: smooth([...done.pts.slice(0, -1), snap(p)]) }], kind)
      break
    }
  }
}

const smooth = (pts: Vec[]): Vec[] => (pts.length < 5 ? pts : ramerDouglasPeuckerD(pts, 0.01).map(({ x, y }) => ({ x, y })))

/** 中斷操作（例如第二指落下改為縮放）；材料與工具都回到拖曳前的位置。 */
export function pointerCancel() {
  if (drag && (drag.kind === 'move' || drag.kind === 'turn')) set({ doc: drag.from })
  if (drag && press) set({ ruler: press.ruler, compass: press.compass })
  drag = null
  press = null
  set({ preview: [], snapMark: null, lens: null })
}

export function drawFullCircle() {
  const { compass } = get()
  draw([circle(compass.needle, compass.r)], 'aux')
}

/** 游標樣式提示：手形可拖、十字可畫、箭頭指線可點。 */
export function cursorAt(p: Vec): string {
  const { tool, faces, compass, ruler, doc, selected, view, outcome, merging } = get()
  if (faces) return 'pointer'
  if (tool === 'pencil') return 'none'
  if (outcome || merging) return 'default'
  if (drag) return drag.kind === 'edge-line' || drag.kind === 'arc' || drag.kind === 'trace' ? 'crosshair' : 'grabbing'
  if (onPen(p)) return 'crosshair'
  if (hitCompass(compass, p, grab())) return 'grab'
  if (nearEdge(p) !== null) return 'crosshair'
  if (hitRuler(ruler, p)) return 'grab'
  if (pickStroke(doc, p, cm(CLICK_PX * 2), true)) return 'pointer'
  const current = doc.pieces.find((q) => q.id === selected)
  if (current && dist(p, rotateHandle(current, view.zoom)) < grab()) return 'grab'
  return pieceAt(doc, p) ? 'grab' : 'default'
}
