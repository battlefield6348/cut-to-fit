import { intersect } from '../geometry/intersections'
import { isFullCircle, nearestOn, pointAt, transform, type Curve } from '../geometry/primitives'
import { boundaryDistance, contains, corners, edges } from '../geometry/region'
import { dist, toLocal, toWorld, type Vec } from '../geometry/vec'
import type { Level } from '../level/types'
import type { Doc } from './drawing'

export interface SnapSet {
  /** 可見頂點、定位點、線段與圓弧交點。 */
  points: Vec[]
  /** 可見輪廓與已畫的線；點吸附落空時才使用。 */
  curves: Curve[]
  visible(p: Vec): boolean
}

const cache = new WeakMap<Doc, { level: Level; set: SnapSet }>()

/** 收集所有「肉眼可見」的吸附對象；絕不包含理想答案或未作圖得出的圓心。 */
export function snapSet(level: Level, doc: Doc): SnapSet {
  const hit = cache.get(doc)
  if (hit?.level === level) return hit.set
  const set = build(level, doc)
  cache.set(doc, { level, set })
  return set
}

function build(level: Level, doc: Doc): SnapSet {
  const covers = doc.pieces.map((q) => ({ q, boundary: edges(q.region) }))
  /** 高於 layer 的材料是否遮住該點；邊緣上的點仍算可見。 */
  const visibleFrom = (layer: number) => (p: Vec) =>
    covers.slice(layer).every(({ q, boundary }) => {
      const local = toLocal(q.pose, p)
      return !contains(q.region, local) || boundaryDistance(boundary, local) < 1e-3
    })

  const points: Vec[] = []
  const curves: Curve[] = []
  const addLayer = (vertices: Vec[], outline: Curve[], strokes: Doc['bench'], layer: number) => {
    const visible = visibleFrom(layer)
    const drawn = strokes.filter((s) => s.geom.t === 'line' || s.geom.t === 'arc').map((s) => s.geom as Curve)
    const marks = strokes.flatMap((s) => (s.geom.t === 'mark' ? [s.geom.p] : s.geom.t === 'path' ? [s.geom.pts[0], s.geom.pts.at(-1)!] : []))
    const ends = drawn.filter((c) => !isFullCircle(c)).flatMap((c) => [pointAt(c, 0), pointAt(c, 1)])
    const crossings = drawn.flatMap((a, i) => [...drawn.slice(i + 1), ...outline].flatMap((b) => intersect(a, b).map((h) => h.p)))
    points.push(...[...vertices, ...marks, ...ends, ...crossings].filter(visible))
    curves.push(...outline, ...drawn)
  }

  addLayer(level.vertices, level.edges, doc.bench, 0)
  doc.pieces.forEach((q, i) => {
    const world = (p: Vec) => toWorld(q.pose, p)
    const outline = edges(q.region).map((e) => transform(e, q.pose))
    const strokes = q.strokes.map((s) => ({ ...s, geom: transform(s.geom, q.pose) }))
    addLayer(corners(q.region).map(world), outline, strokes, i + 1)
  })
  return { points, curves, visible: visibleFrom(0) }
}

export interface Snap { p: Vec; kind: 'point' | 'curve' | 'none' }

export function snapPoint(set: SnapSet, p: Vec, tol: number): Snap {
  let best: Vec | null = null
  let bestD = tol
  for (const q of set.points) {
    const d = dist(p, q)
    if (d < bestD) [best, bestD] = [q, d]
  }
  if (best) return { p: best, kind: 'point' }
  // 線上吸附範圍較小，避免干擾自由落點
  bestD = tol * 0.6
  for (const c of set.curves) {
    const n = nearestOn(c, p)
    if (n.d < bestD) [best, bestD] = [n.p, n.d]
  }
  return best ? { p: best, kind: 'curve' } : { p, kind: 'none' }
}

export const NO_SNAP: SnapSet = { points: [], curves: [], visible: () => true }
