import { create } from 'zustand'
import type { Geom } from '../geometry/primitives'
import { area, bounds, contains, intersection, transformRegion, type Box, type Region } from '../geometry/region'
import { toLocal, vec, type Pose, type Vec } from '../geometry/vec'
import { generateLevel, parseCode, randomSeed } from '../level/generator'
import type { Difficulty, Level } from '../level/types'
import type { Compass } from '../tools/compass'
import { applyCut, computeFaces, type Face } from '../tools/cutting'
import { clearStrokes, type Doc, type Piece } from '../tools/drawing'
import { RULER_LENGTH, RULER_WIDTH, type Ruler } from '../tools/ruler'
import { emit } from './events'
import { evaluate, type Grade, type Score } from './scoring'
import { loadSaved, persist, type Best, type Saved, type Settings } from './storage'

export type Tool = 'hand' | 'ruler' | 'compass' | 'pencil'
export type PencilMode = 'aux' | 'cut' | 'assign' | 'erase'
export type CompassMode = 'open' | 'arc' | 'trace'

/** 畫面左上角對應的世界座標與每公分像素數。 */
export interface View { x: number; y: number; zoom: number }

export interface Outcome extends Score { seconds: number; record: boolean }

export interface GameState {
  screen: 'menu' | 'play'
  level: Level
  endless: boolean
  /** 無盡模式中目前是第幾關（從 1 開始）。 */
  round: number
  doc: Doc
  past: Doc[]
  future: Doc[]
  tool: Tool
  pencilMode: PencilMode
  compassMode: CompassMode
  ruler: Ruler
  compass: Compass
  /** 正在畫、尚未落筆定案的圖形（世界座標）。 */
  preview: Geom[]
  /** 目前吸附到的位置，僅供提示。 */
  snapMark: Vec | null
  selected: number | null
  faces: Face[] | null
  outcome: Outcome | null
  /** 合併動畫播放中，暫停所有操作。 */
  merging: boolean
  /** 提交前的作業內容，供「繼續修改」還原。 */
  beforeSubmit: Doc | null
  startedAt: number
  view: View
  viewport: { w: number; h: number }
  saved: Saved
  toast: { text: string; id: number } | null
}

const freshDoc = (level: Level): Doc => ({
  pieces: level.boards.map((b, i) => ({ id: i + 1, board: i, region: b.region, pose: b.pose, strokes: [] })),
  bench: [],
  nextId: level.boards.length + 1,
  draws: 0,
  cuts: 0,
})

const TOOL_SHELF = 0.8

/** 放樣圖、木條與工具初始擺放的整體範圍。 */
export function worldBox(level: Level): Box {
  const boards = level.boards.flatMap((b) => transformRegion(b.region, b.pose).flat())
  const box = bounds([...level.target.flat(), ...level.walls.flat(2), ...boards])
  return { min: box.min, max: vec(box.max.x, box.max.y + TOOL_SHELF + RULER_WIDTH) }
}

export function parkedTools(level: Level): { ruler: Ruler; compass: Compass } {
  const box = worldBox(level)
  const shelf = box.max.y - RULER_WIDTH
  return {
    ruler: { pos: vec(Math.min(0, box.max.x - RULER_LENGTH), shelf), rot: 0, pin: null },
    compass: { needle: vec(box.min.x + 3, box.max.y), angle: 0, r: 3 },
  }
}

export function fitView(level: Level, { w, h }: { w: number; h: number }): View {
  const { min, max } = worldBox(level)
  const pad = 1
  const zoom = Math.min(w / (max.x - min.x + pad * 2), h / (max.y - min.y + pad * 2))
  return { zoom, x: (min.x + max.x) / 2 - w / 2 / zoom, y: (min.y + max.y) / 2 - h / 2 / zoom }
}

function levelState(level: Level, viewport: GameState['viewport']) {
  return {
    level, doc: freshDoc(level), past: [], future: [], ...parkedTools(level),
    tool: 'hand' as Tool, pencilMode: 'aux' as PencilMode, compassMode: 'open' as CompassMode,
    preview: [], snapMark: null, selected: null, faces: null, outcome: null, merging: false, beforeSubmit: null, startedAt: Date.now(), view: fitView(level, viewport),
  }
}

const saved = loadSaved()
const viewport = { w: 1280, h: 640 }

export const useGame = create<GameState>(() => ({
  screen: 'menu', endless: false, round: 1, viewport, saved, toast: null,
  ...levelState(generateLevel({ difficulty: 1, seed: 'WORKSHOP' }), viewport),
}))

const { getState: get, setState: set } = useGame

function save(patch: Partial<Saved>) {
  const next = { ...get().saved, ...patch }
  persist(next)
  set({ saved: next })
}

export function toast(text: string) {
  set({ toast: { text, id: (get().toast?.id ?? 0) + 1 } })
}

// ── 關卡流程 ─────────────────────────────

export function startLevel(difficulty: Difficulty, seed = randomSeed(), endless = false, round = 1) {
  const level = generateLevel({ difficulty, seed })
  set({ ...levelState(level, get().viewport), screen: 'play', endless, round })
  save({ lastCode: level.code, difficulty })
}

/** 以種子碼開始；格式錯誤時回傳 false。 */
export function startFromCode(text: string): boolean {
  const parsed = parseCode(text, get().saved.difficulty)
  if (!parsed) return false
  startLevel(parsed.difficulty, parsed.seed)
  return true
}

const ROUNDS_PER_DIFFICULTY = 3
const endlessDifficulty = (round: number) => Math.min(5, 1 + Math.floor((round - 1) / ROUNDS_PER_DIFFICULTY)) as Difficulty

export const startEndless = () => startLevel(1, undefined, true)

export function nextLevel() {
  const { endless, round, level } = get()
  if (endless) startLevel(endlessDifficulty(round + 1), undefined, true, round + 1)
  else startLevel(level.difficulty)
}

export const resetLevel = () => set(levelState(get().level, get().viewport))
export const openMenu = () => set({ screen: 'menu', merging: false })

// ── 作業內容與復原 ─────────────────────────

const HISTORY_LIMIT = 200

/** 套用一次可復原的變更。from 供拖曳時指定起始狀態。 */
export function commit(doc: Doc, from = get().doc) {
  if (doc === from) return
  set({ doc, past: [...get().past, from].slice(-HISTORY_LIMIT), future: [] })
}

export function undo() {
  const { past, future, doc, faces, outcome, merging } = get()
  if (!past.length || faces || outcome || merging) return
  set({ doc: past[past.length - 1], past: past.slice(0, -1), future: [doc, ...future], snapMark: null })
}

export function redo() {
  const { past, future, doc, faces, outcome, merging } = get()
  if (!future.length || faces || outcome || merging) return
  set({ doc: future[0], past: [...past, doc], future: future.slice(1), snapMark: null })
}

export function clearDrawing() {
  const { doc } = get()
  if (doc.bench.length || doc.pieces.some((p) => p.strokes.length)) commit(clearStrokes(doc))
}

// ── 工具 ────────────────────────────────

export function selectTool(tool: Tool) {
  set({ tool, snapMark: null, preview: [], ...(tool === 'hand' ? {} : { selected: null }) })
  bringIntoView(tool)
}

/** 工具在畫面外時拿回視野中央。 */
function bringIntoView(tool: Tool) {
  const { view, viewport: vp, ruler, compass } = get()
  const center = vec(view.x + vp.w / 2 / view.zoom, view.y + vp.h / 2 / view.zoom)
  const visible = (p: Vec) => Math.abs(p.x - center.x) < vp.w / 2 / view.zoom && Math.abs(p.y - center.y) < vp.h / 2 / view.zoom
  if (tool === 'ruler' && !visible(ruler.pos)) set({ ruler: { ...ruler, pin: null, pos: center } })
  if (tool === 'compass' && !visible(compass.needle)) set({ compass: { ...compass, needle: center } })
}

export const setPencilMode = (pencilMode: PencilMode) => set({ pencilMode, preview: [] })
export const setCompassMode = (compassMode: CompassMode) => set({ compassMode, preview: [] })

export const updateSettings = (patch: Partial<Settings>) => save({ settings: { ...get().saved.settings, ...patch } })
export const markHelpSeen = () => save({ seenHelp: true })

// ── 視野 ────────────────────────────────

/** 玩家尚未調整視野時重新置入全景；否則保持原本的中心與縮放。 */
export function setViewport(w: number, h: number) {
  const { level, view, viewport: old } = get()
  if (w <= 0 || h <= 0 || (w === old.w && h === old.h)) return
  const untouched = Object.entries(fitView(level, old)).every(([k, v]) => view[k as keyof View] === v)
  const kept = { ...view, x: view.x + (old.w - w) / 2 / view.zoom, y: view.y + (old.h - h) / 2 / view.zoom }
  set({ viewport: { w, h }, view: untouched ? fitView(level, { w, h }) : kept })
}

export const resetView = () => set({ view: fitView(get().level, get().viewport) })

/** 以畫面座標 (sx, sy) 為中心縮放。 */
export function zoomAt(sx: number, sy: number, factor: number) {
  const { view } = get()
  const zoom = Math.min(600, Math.max(10, view.zoom * factor))
  set({ view: { zoom, x: view.x + sx / view.zoom - sx / zoom, y: view.y + sy / view.zoom - sy / zoom } })
}

export function panBy(dx: number, dy: number) {
  const { view } = get()
  set({ view: { ...view, x: view.x - dx / view.zoom, y: view.y - dy / view.zoom } })
}

// ── 裁切與提交 ────────────────────────────

export function beginCut() {
  const { doc } = get()
  if (!doc.pieces.some((p) => p.strokes.some((s) => s.kind === 'cut'))) {
    toast('材料上還沒有裁切線。用鉛筆的「指定裁切」點選要裁切的線。')
    return
  }
  const faces = doc.pieces.flatMap(computeFaces)
  if (!faces.length) {
    toast('裁切線還沒有把材料分成兩塊以上，請確認線條首尾相接。')
    return
  }
  set({ faces, selected: null, preview: [], snapMark: null })
}

export const cancelCut = () => set({ faces: null })

export function toggleFace(world: Vec) {
  const { faces, doc } = get()
  if (!faces) return
  const poseOf = (id: number): Pose => doc.pieces.find((p) => p.id === id)!.pose
  const index = faces.findLastIndex((f) => contains(f.region, toLocal(poseOf(f.pieceId), world)))
  if (index >= 0) set({ faces: faces.map((f, i) => (i === index ? { ...f, keep: !f.keep } : f)) })
}

/** 每塊被裁切的材料都至少保留一個區域，才能執行裁切。 */
export const canConfirmCut = (faces: Face[]) => faces.every((f) => faces.some((g) => g.pieceId === f.pieceId && g.keep))

export function confirmCut() {
  const { faces, doc } = get()
  if (!faces || !canConfirmCut(faces)) return
  const offcuts = faces.filter((f) => !f.keep).map((f): { region: Region; board: number } => {
    const piece = doc.pieces.find((p) => p.id === f.pieceId)!
    return { region: transformRegion(f.region, piece.pose), board: piece.board }
  })
  commit(applyCut(doc, faces))
  set({ faces: null, tool: 'hand' })
  emit({ type: 'cut', offcuts })
}

const bothCut = (level: Level, doc: Doc) => level.boards.every((b, i) => {
  const mine = doc.pieces.filter((p) => p.board === i)
  return mine.length > 0 && mine.every((p) => p.region !== b.region)
})

/**
 * 合併後的擺放。木條轉半圈外形相同，玩家可能從另一端下刀；
 * 也可能已自行擺好。三者取最符合放樣圖的一種。
 */
function joinedPieces(level: Level, doc: Doc): Piece[] {
  return level.boards.flatMap(({ home }, board) => {
    const mine = doc.pieces.filter((p) => p.board === board)
    const options = [home, { ...home, rot: home.rot + Math.PI }].map((pose) => mine.map((p) => ({ ...p, pose })))
    const matched = (ps: Piece[]) => ps.reduce((s, p) => s + area(intersection(level.zones[board].region, transformRegion(p.region, p.pose))), 0)
    return [...options, mine].reduce((a, b) => (matched(b) > matched(a) + 1e-3 ? b : a))
  })
}

/** 提交：兩片先滑到一起，渲染層播完動畫後呼叫 finishMerge 評分。 */
export function submit() {
  const { level, doc, merging, faces, outcome } = get()
  if (merging || faces || outcome) return
  if (!bothCut(level, doc)) {
    toast('左右兩片都要裁切過，才能提交合併。')
    return
  }
  const from = new Map(doc.pieces.map((p) => [p.id, p.pose]))
  set({
    doc: { ...doc, pieces: joinedPieces(level, doc) }, beforeSubmit: doc, merging: true,
    tool: 'hand', selected: null, preview: [], snapMark: null, view: fitView(level, get().viewport),
  })
  emit({ type: 'merging', from })
}

export function finishMerge() {
  if (!get().merging) return
  set({ merging: false })
  emit({ type: 'joined' })
  score()
}

const RANK: Record<Grade, number> = { S: 4, A: 3, B: 2, C: 1, D: 0 }
const isBetter = (a: Best, b?: Best) => !b || RANK[a.grade] > RANK[b.grade] || (a.grade === b.grade && a.fit > b.fit)

function score() {
  const { level, doc, startedAt, saved: s, endless, round } = get()
  const result = evaluate(level, doc.pieces.map((p) => ({ board: p.board, region: transformRegion(p.region, p.pose) })))
  const seconds = Math.round((Date.now() - startedAt) / 1000)
  const best: Best = { fit: result.fit, grade: result.grade, seconds, draws: doc.draws, cuts: doc.cuts, waste: result.waste }
  const record = result.installed && isBetter(best, s.best[level.code])
  set({ outcome: { ...result, seconds, record }, selected: null, preview: [], snapMark: null })
  save({
    ...(record ? { best: { ...s.best, [level.code]: best } } : {}),
    ...(endless && result.grade !== 'D' ? { endlessBest: Math.max(s.endlessBest, round) } : {}),
  })
  emit({ type: 'submitted', grade: result.grade })
}

/** 關閉結果，回到提交前的狀態繼續修改。 */
export const resumeWork = () => set({ outcome: null, beforeSubmit: null, doc: get().beforeSubmit ?? get().doc })

export const shareUrl = (code: string) => `${location.origin}${location.pathname}?seed=${code}`
