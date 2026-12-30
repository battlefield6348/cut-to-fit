import {
  ClipType, differenceD, EndType, FillRule, inflatePathsD, intersectD, JoinType, PolyTreeD, booleanOpDWithPolyTree,
  simplifyPathsD, unionD, type PolyPathD,
} from 'clipper2-ts'
import { line, type Line } from './primitives'
import { cross, dist, sub, toWorld, type Pose, type Vec } from './vec'

/** 多邊形集合：外環與孔洞方向相反（Clipper 慣例），可含多個外環。 */
export type Region = Vec[][]

/** 小數位數：1e-5 公分的整數格點。 */
const PRECISION = 5
const RULE = FillRule.NonZero

const plain = (paths: { x: number; y: number }[][]): Region => paths.map((p) => p.map(({ x, y }) => ({ x, y })))

const signedArea = (p: Vec[]) => {
  let s = 0
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j].x * p[i].y - p[i].x * p[j].y
  return s / 2
}

/** 將外環與孔洞整理成方向正確的 Region。 */
export function makeRegion(outer: Vec[], holes: Vec[][] = []): Region {
  const orient = (p: Vec[], positive: boolean) => (signedArea(p) > 0 === positive ? p : [...p].reverse())
  return [orient(outer, true), ...holes.map((h) => orient(h, false))]
}

export const union = (a: Region, b: Region = []): Region => plain(unionD(a, b, RULE, PRECISION))
export const intersection = (a: Region, b: Region): Region => plain(intersectD(a, b, RULE, PRECISION))
export const difference = (a: Region, b: Region): Region => plain(differenceD(a, b, RULE, PRECISION))
export const area = (r: Region) => Math.abs(r.reduce((s, p) => s + signedArea(p), 0))

export const offset = (r: Region, d: number, miterLimit = 4): Region =>
  plain(inflatePathsD(r, d, JoinType.Miter, EndType.Polygon, miterLimit, PRECISION))

/** 以指定寬度將折線展開為帶狀區域。 */
export const strip = (paths: Vec[][], width: number): Region =>
  plain(inflatePathsD(paths, width / 2, JoinType.Miter, EndType.Butt, 4, PRECISION))

export const simplify = (r: Region, eps: number): Region => plain(simplifyPathsD(r, eps, true)).filter((p) => p.length > 2)

/** 拆成互不相連的區域，各自保留孔洞。 */
export function components(r: Region): Region[] {
  const tree = new PolyTreeD()
  booleanOpDWithPolyTree(ClipType.Union, r, null, tree, RULE, PRECISION)
  const out: Region[] = []
  const visitOuter = (node: PolyPathD) => {
    const holes = children(node)
    out.push(plain([node.poly!, ...holes.map((h) => h.poly!)]))
    holes.forEach((h) => children(h).forEach(visitOuter))
  }
  children(tree).forEach(visitOuter)
  return out
}

function children(node: PolyPathD): PolyPathD[] {
  return Array.from({ length: node.count }, (_, i) => node.child(i) as PolyPathD)
}

export function contains(r: Region, p: Vec): boolean {
  let inside = false
  for (const poly of r) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = [poly[i], poly[j]]
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
    }
  }
  return inside
}

export const edges = (r: Region): Line[] => r.flatMap((p) => p.map((a, i) => line(a, p[(i + 1) % p.length])))

/** 評分的熱點路徑，以純數值計算避免配置暫存物件。 */
export function boundaryDistance(boundary: Line[], p: Vec): number {
  let best = Infinity
  for (const { a, b } of boundary) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const px = p.x - a.x
    const py = p.y - a.y
    const u = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
    const ex = px - u * dx
    const ey = py - u * dy
    best = Math.min(best, ex * ex + ey * ey)
  }
  return Math.sqrt(best)
}

export const sampleLines = (lines: Line[], step: number): Vec[] =>
  lines.flatMap(({ a, b }) => {
    const n = Math.max(1, Math.ceil(dist(a, b) / step))
    return Array.from({ length: n }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }))
  })

export const transformRegion = (r: Region, pose: Pose): Region => r.map((p) => p.map((v) => toWorld(pose, v)))

/** 真正的轉角；圓弧近似產生的微小轉折不算。 */
export function corners(r: Region, minTurn = 0.2): Vec[] {
  return r.flatMap((p) =>
    p.filter((v, i) => {
      const a = sub(v, p[(i + p.length - 1) % p.length])
      const b = sub(p[(i + 1) % p.length], v)
      return Math.abs(Math.atan2(cross(a, b), a.x * b.x + a.y * b.y)) > minTurn
    }),
  )
}

export interface Box { min: Vec; max: Vec }

export function bounds(pts: Vec[]): Box {
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  return { min: { x: Math.min(...xs), y: Math.min(...ys) }, max: { x: Math.max(...xs), y: Math.max(...ys) } }
}
