import { intersect } from '../geometry/intersections'
import { circle, curvesOf, isFullCircle, nearestOn, nearestOnGeom, pointAt, subCurve, toLocalGeom, transform, type Curve, type Geom } from '../geometry/primitives'
import { boundaryDistance, contains, edges, type Region } from '../geometry/region'
import { dist, toLocal, type Pose, type Vec } from '../geometry/vec'

export type StrokeKind = 'aux' | 'cut'

export interface Stroke {
  id: number
  geom: Geom
  kind: StrokeKind
  /** 由輔助線指定而來的裁切線；取消指定時直接移除。 */
  overlay?: boolean
}

/** 材料片。region 與 strokes 皆為材料自身的局部座標，因此畫線會隨材料移動。 */
export interface Piece {
  id: number
  board: number
  region: Region
  pose: Pose
  strokes: Stroke[]
}

/** 可復原的作業內容；所有操作都回傳新物件。 */
export interface Doc {
  /** 由下而上排列。 */
  pieces: Piece[]
  bench: Stroke[]
  nextId: number
  draws: number
  cuts: number
}

const MIN_PART = 0.005

const isInside = (region: Region, boundary: ReturnType<typeof edges>, p: Vec) =>
  contains(region, p) || boundaryDistance(boundary, p) < 1e-4

/** 將圖形依區域切成內、外兩部分，圓弧參數保持精確。 */
export function splitByRegion(g: Geom, region: Region): { inside: Geom[]; outside: Geom[] } {
  const boundary = edges(region)
  const inside: Geom[] = []
  const outside: Geom[] = []
  const bucket = (p: Vec) => (isInside(region, boundary, p) ? inside : outside)
  if (g.t === 'mark') {
    bucket(g.p).push(g)
    return { inside, outside }
  }
  if (g.t === 'path') {
    for (const part of curvesOf(g).flatMap((c) => splitCurve(c, boundary))) {
      const list = bucket(pointAt(part, 0.5))
      const [a, b] = [pointAt(part, 0), pointAt(part, 1)]
      const last = list.at(-1)
      if (last?.t === 'path' && dist(last.pts.at(-1)!, a) < 1e-6) last.pts.push(b)
      else list.push({ t: 'path', pts: [a, b] })
    }
    return { inside, outside }
  }
  const parts = splitCurve(g, boundary)
  const allIn = parts.every((p) => isInside(region, boundary, pointAt(p, 0.5)))
  const allOut = parts.every((p) => !isInside(region, boundary, pointAt(p, 0.5)))
  if (allIn) return { inside: [g], outside }
  if (allOut) return { inside, outside: [g] }
  for (const p of parts) bucket(pointAt(p, 0.5)).push(p)
  return { inside, outside }
}

function splitCurve(c: Curve, others: Curve[]): Curve[] {
  const us = others.flatMap((o) => intersect(c, o).map((h) => h.ua))
  return splitAt(c, us)
}

function splitAt(c: Curve, us: number[]): Curve[] {
  const stops = [0, ...us, 1].sort((a, b) => a - b).filter((u, i, all) => i === 0 || u - all[i - 1] > 1e-7)
  return stops.slice(1).map((u, i) => subCurve(c, stops[i], u))
}

/** 在世界座標畫下一筆：落在材料上的部分附著於最上層材料，其餘留在工作桌。 */
export function addStroke(doc: Doc, geom: Geom, kind: StrokeKind): Doc {
  let rest: Geom[] = [geom]
  let nextId = doc.nextId
  const pieces = [...doc.pieces]
  for (let i = pieces.length - 1; i >= 0; i--) {
    const piece = pieces[i]
    const split = rest.map((g) => splitByRegion(toLocalGeom(g, piece.pose), piece.region))
    const added = split.flatMap((s) => s.inside).filter(isVisible).map((g): Stroke => ({ id: nextId++, geom: g, kind }))
    if (added.length) pieces[i] = { ...piece, strokes: [...piece.strokes, ...added] }
    rest = split.flatMap((s) => s.outside).map((g) => transform(g, piece.pose))
  }
  const bench = rest.filter(isVisible).map((g): Stroke => ({ id: nextId++, geom: g, kind: 'aux' }))
  return { ...doc, pieces, bench: [...doc.bench, ...bench], nextId, draws: doc.draws + 1 }
}

const isVisible = (g: Geom) => g.t === 'mark' || curvesOf(g).some((c) => dist(pointAt(c, 0), pointAt(c, 0.5)) > MIN_PART)

interface Pick { piece: Piece | null; stroke: Stroke }

export const pieceAt = (doc: Doc, p: Vec): Piece | null =>
  doc.pieces.findLast((q) => contains(q.region, toLocal(q.pose, p))) ?? null

/** 找出游標下最近的畫線；材料上的點只會選到該材料的線。 */
export function pickStroke(doc: Doc, p: Vec, tol: number, onlyPieces = false): Pick | null {
  const piece = pieceAt(doc, p)
  const [strokes, local] = piece ? [piece.strokes, toLocal(piece.pose, p)] : [onlyPieces ? [] : doc.bench, p]
  let best: Pick | null = null
  let bestD = tol
  for (const stroke of strokes) {
    // 裁切線疊在輔助線上方，同距離時優先選取
    const d = nearestOnGeom(stroke.geom, local) - (stroke.kind === 'cut' ? 1e-6 : 0)
    if (d < bestD) [best, bestD] = [{ piece, stroke }, d]
  }
  return best
}

const withStrokes = (doc: Doc, piece: Piece | null, strokes: Stroke[]): Doc =>
  piece ? { ...doc, pieces: doc.pieces.map((q) => (q.id === piece.id ? { ...q, strokes } : q)) } : { ...doc, bench: strokes }

export function eraseStroke(doc: Doc, { piece, stroke }: Pick): Doc {
  return withStrokes(doc, piece, (piece?.strokes ?? doc.bench).filter((s) => s.id !== stroke.id))
}

export const clearStrokes = (doc: Doc): Doc => ({ ...doc, bench: [], pieces: doc.pieces.map((p) => ({ ...p, strokes: [] })) })

/**
 * 切換裁切線指定。預設只指定游標所在、相鄰兩交點之間的一段，
 * 這樣作圖時多畫的延長線不必另外擦除；whole 為真時指定整條。
 */
export function toggleCut(doc: Doc, p: Vec, tol: number, whole: boolean): Doc | null {
  const hit = pickStroke(doc, p, tol, true)
  if (!hit?.piece || hit.stroke.geom.t === 'mark') return null
  const { piece, stroke } = hit
  if (stroke.kind === 'cut') {
    const next = stroke.overlay
      ? piece.strokes.filter((s) => s.id !== stroke.id)
      : piece.strokes.map((s) => (s.id === stroke.id ? { ...s, kind: 'aux' as const } : s))
    return withStrokes(doc, piece, next)
  }
  const local = toLocal(piece.pose, p)
  const geom = whole || stroke.geom.t === 'path' ? stroke.geom : segmentUnder(stroke.geom as Curve, piece, stroke.id, local)
  return { ...withStrokes(doc, piece, [...piece.strokes, { id: doc.nextId, geom, kind: 'cut', overlay: true }]), nextId: doc.nextId + 1 }
}

function segmentUnder(c: Curve, piece: Piece, ownId: number, p: Vec): Curve {
  const others = piece.strokes.filter((s) => s.id !== ownId).flatMap((s) => curvesOf(s.geom))
  const us = others.flatMap((o) => intersect(c, o).map((h) => h.ua))
  // 整圓沒有端點：以第一個交點為起點，避免在角度 0 處被切斷
  if (isFullCircle(c) && us.length && c.t === 'arc') {
    const start = c.start + c.sweep * us[0]
    const shifted = us.map((u) => (u - us[0] + 1) % 1)
    return closest(splitAt({ ...circle(c.c, c.r), start }, shifted.map((u) => (c.sweep < 0 ? (1 - u) % 1 : u))), p)
  }
  return closest(splitAt(c, us), p)
}

const closest = (parts: Curve[], p: Vec) => parts.reduce((a, b) => (nearestOn(b, p).d < nearestOn(a, p).d ? b : a))
