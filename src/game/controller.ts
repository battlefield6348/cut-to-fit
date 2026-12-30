import { ramerDouglasPeuckerD } from 'clipper2-ts'
import { circle, line, type Arc, type Geom } from '../geometry/primitives'
import { add, angleOf, dist, sub, toWorld, wrapAngle, type Pose, type Vec } from '../geometry/vec'
import {
  advanceTrace, compassTip, hitCompass, locate, openTo, pointAtLength, sweepTo, traceCurves, type Compass, type Trace,
} from '../tools/compass'
import { addStroke, eraseStroke, pickStroke, pieceAt, toggleCut, type Doc, type Piece } from '../tools/drawing'
import { anchorsFor, snapMove, snapRotate, type Anchors } from '../tools/placement'
import { alongEdge, edgePoint, hitRuler, moveRuler, rotateRuler, RULER_LENGTH, slideRuler, snapAlongEdge, type Ruler } from '../tools/ruler'
import { NO_SNAP, snapPoint, snapSet } from '../tools/snapping'
import { emit } from './events'
import { commit, panBy, selectTool, toast, toggleFace, useGame } from './store'

const { getState: get, setState: set } = useGame

/** 皆以螢幕像素定義，再依縮放換算為公分。 */
const SNAP_PX = 12
const GRAB_PX = 16
const CLICK_PX = 4
export const HANDLE_PX = 34

interface Modifiers { shift: boolean }

type Drag =
  | { kind: 'pan' }
  | { kind: 'move'; piece: Piece; offset: Vec; anchors: Anchors; from: Doc }
  | { kind: 'turn'; piece: Piece; pivot: Vec; last: number; turn: number; anchors: Anchors; from: Doc }
  | { kind: 'ruler-move'; offset: Vec }
  | { kind: 'ruler-turn'; origin: Ruler; pivot: Vec; grabbed: Vec }
  | { kind: 'compass-move'; offset: Vec }
  | { kind: 'compass-open'; offset: Vec }
  | { kind: 'arc'; arc: Arc }
  | { kind: 'trace'; trace: Trace; offset: Vec }
  | { kind: 'edge-line'; from: number; to: number }
  | { kind: 'freehand'; pts: Vec[]; start: Vec }
  | { kind: 'tap' }

let drag: Drag | null = null
/** 最近一次貼齊的角，作為旋轉材料的軸心。 */
let pinned: { pieceId: number; at: Vec } | null = null

const cm = (px: number) => px / get().view.zoom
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

export function pointerDown(p: Vec, mods: Modifiers = { shift: false }) {
  const { tool, faces, outcome, merging } = get()
  if (merging) drag = { kind: 'tap' }
  else if (outcome) drag = { kind: 'pan' }
  else if (faces) {
    toggleFace(p)
    drag = { kind: 'tap' }
  } else if (tool === 'pencil') drag = pencilDown(p, mods)
  else drag = grabTool(p) ?? (tool === 'hand' ? grabPiece(p) : null) ?? { kind: 'pan' }
}

/** 兩件工具重疊時，優先抓取目前使用中的那一件。 */
function grabTool(p: Vec): Drag | null {
  if (get().tool === 'ruler') return grabRuler(p) ?? grabCompass(p)
  return grabCompass(p) ?? grabRuler(p)
}

function grabCompass(p: Vec): Drag | null {
  const { compass, compassMode, tool } = get()
  const part = hitCompass(compass, p, cm(GRAB_PX))
  if (part) {
    if (tool !== 'compass') selectTool('compass')
    if (part !== 'tip') return { kind: 'compass-move', offset: sub(compass.needle, p) }
    if (compassMode === 'open') return { kind: 'compass-open', offset: sub(compassTip(compass), p) }
    if (compassMode === 'arc') return startArc(compass)
    return startTrace(compass)
  }
  // 畫弧模式下，直接從圓周任一處下筆
  const onRim = Math.abs(dist(p, compass.needle) - compass.r) < cm(GRAB_PX)
  if (tool !== 'compass' || compassMode !== 'arc' || !onRim) return null
  const turned = { ...compass, angle: angleOf(sub(p, compass.needle)) }
  set({ compass: turned })
  return startArc(turned)
}

function grabRuler(p: Vec): Drag | null {
  const { ruler, tool } = get()
  const hit = hitRuler(ruler, p)
  if (!hit) return null
  if (tool !== 'ruler') selectTool('ruler')
  if (hit === 'body') return { kind: 'ruler-move', offset: sub(ruler.pos, p) }
  const opposite = edgePoint(ruler, hit === 'start' ? RULER_LENGTH : 0)
  const pivot = ruler.pin && dist(ruler.pin, p) > 1.5 ? ruler.pin : opposite
  return { kind: 'ruler-turn', origin: ruler, pivot, grabbed: p }
}

const startArc = (c: Compass): Drag => ({ kind: 'arc', arc: { t: 'arc', c: c.needle, r: c.r, start: c.angle, sweep: 0 } })

function startTrace(c: Compass): Drag {
  const { level } = get()
  const loops = [...level.zones.map((z) => z.cut), level.outline]
  const best = loops.map((loop) => ({ loop, ...locate(loop, c.needle) })).reduce((a, b) => (b.d < a.d ? b : a))
  if (best.d > cm(SNAP_PX) || !snapSet(level, get().doc).visible(c.needle)) {
    toast('轉印前，請先把圓規的針腳放在看得見的放樣圖輪廓上。')
    return { kind: 'tap' }
  }
  const needle = pointAtLength(best.loop, best.s)
  set({ compass: { ...c, needle } })
  return { kind: 'trace', trace: { loop: best.loop, start: best.s, at: best.s }, offset: sub(compassTip(c), c.needle) }
}

function grabPiece(p: Vec): Drag | null {
  const { doc, selected, level, view } = get()
  const current = doc.pieces.find((q) => q.id === selected)
  if (current && dist(p, rotateHandle(current, view.zoom)) < cm(GRAB_PX)) {
    const pivot = pinned?.pieceId === current.id ? pinned.at : pieceCenter(current)
    return { kind: 'turn', piece: current, pivot, last: angleOf(sub(p, pivot)), turn: 0, anchors: anchorsFor(level, doc, current), from: doc }
  }
  const piece = pieceAt(doc, p)
  set({ selected: piece?.id ?? null })
  if (!piece) return null
  // 拿起的材料移到最上層
  const raised = { ...doc, pieces: [...doc.pieces.filter((q) => q.id !== piece.id), piece] }
  return { kind: 'move', piece, offset: sub(piece.pose.pos, p), anchors: anchorsFor(level, raised, piece), from: doc }
}

function pencilDown(p: Vec, mods: Modifiers): Drag {
  const { pencilMode, ruler, doc } = get()
  if (pencilMode === 'erase') {
    const hit = pickStroke(doc, p, cm(GRAB_PX))
    if (hit) commit(eraseStroke(doc, hit))
    return { kind: 'tap' }
  }
  if (pencilMode === 'assign') {
    const next = toggleCut(doc, p, cm(GRAB_PX), mods.shift)
    if (next) commit(next)
    else toast('請點選材料上已畫好的線。')
    return { kind: 'tap' }
  }
  const t = alongEdge(ruler, p, cm(GRAB_PX))
  if (t !== null) {
    const from = snapEdge(ruler, t)
    return { kind: 'edge-line', from, to: from }
  }
  const start = snap(p)
  return { kind: 'freehand', pts: [start], start: p }
}

function snapEdge(ruler: Ruler, t: number): number {
  const s = snapAlongEdge(ruler, t, snapping().points, cm(SNAP_PX))
  markSnap(s.snapped ? edgePoint(ruler, s.t) : null)
  return s.t
}

export function pointerMove(p: Vec, screenDelta: Vec, mods: Modifiers = { shift: false }) {
  if (!drag) return hover(p)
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
      drag.arc = sweepTo(drag.arc, p)
      return set({ compass: { ...compass, angle: drag.arc.start + drag.arc.sweep }, preview: [drag.arc] })
    case 'trace': {
      const next = advanceTrace(drag.trace, sub(p, drag.offset))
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
  if (tool !== 'pencil' || pencilMode === 'erase' || pencilMode === 'assign' || faces || outcome) return
  const t = alongEdge(ruler, p, cm(GRAB_PX))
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
  drag = null
  if (!done) return
  const { pencilMode, doc } = get()
  const kind = pencilMode === 'cut' ? 'cut' : 'aux'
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
      const [a, b] = [edgePoint(get().ruler, done.from), edgePoint(get().ruler, done.to)]
      draw([dist(a, b) < cm(CLICK_PX) ? { t: 'mark', p: a } : line(a, b)], kind)
      break
    }
    case 'freehand': {
      const length = done.pts.slice(1).reduce((s, q, i) => s + dist(q, done.pts[i]), 0)
      if (length < cm(CLICK_PX) && dist(p, done.start) < cm(CLICK_PX)) draw([{ t: 'mark', p: done.pts[0] }], kind)
      else draw([{ t: 'path', pts: smooth([...done.pts.slice(0, -1), snap(p)]) }], kind)
      break
    }
  }
  set({ preview: [], snapMark: null })
}

const smooth = (pts: Vec[]): Vec[] => (pts.length < 5 ? pts : ramerDouglasPeuckerD(pts, 0.01).map(({ x, y }) => ({ x, y })))

/** 中斷操作（例如第二指落下改為縮放）；材料回到拖曳前的位置。 */
export function pointerCancel() {
  if (drag && (drag.kind === 'move' || drag.kind === 'turn')) set({ doc: drag.from })
  drag = null
  set({ preview: [], snapMark: null })
}

export function drawFullCircle() {
  const { compass } = get()
  draw([circle(compass.needle, compass.r)], 'aux')
}

/** 游標樣式提示。 */
export function cursorAt(p: Vec): string {
  const { tool, faces, compass, ruler, doc, selected, view } = get()
  if (faces) return 'pointer'
  if (tool === 'pencil') return 'none'
  if (drag) return 'grabbing'
  if (hitCompass(compass, p, cm(GRAB_PX)) || hitRuler(ruler, p)) return 'grab'
  if (tool !== 'hand') return 'default'
  const current = doc.pieces.find((q) => q.id === selected)
  if (current && dist(p, rotateHandle(current, view.zoom)) < cm(GRAB_PX)) return 'grab'
  return pieceAt(doc, p) ? 'grab' : 'default'
}

