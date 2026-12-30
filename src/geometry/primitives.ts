import { add, angleOf, clamp, dist, dot, inversePose, lerp, len, polar, sub, toWorld, vec, wrapAngle, type Pose, type Vec } from './vec'

export interface Line { t: 'line'; a: Vec; b: Vec }
/** sweep 帶正負號；|sweep| = 2π 為整圓。 */
export interface Arc { t: 'arc'; c: Vec; r: number; start: number; sweep: number }
export interface Freehand { t: 'path'; pts: Vec[] }
export interface Mark { t: 'mark'; p: Vec }

export type Curve = Line | Arc
export type Geom = Curve | Freehand | Mark

export const FULL = Math.PI * 2
/** 圓弧轉多邊形時的最大弦高誤差（公分）。 */
export const FLATTEN_TOL = 0.001

export const line = (a: Vec, b: Vec): Line => ({ t: 'line', a, b })
export const circle = (c: Vec, r: number): Arc => ({ t: 'arc', c, r, start: 0, sweep: FULL })
export const isFullCircle = (c: Curve) => c.t === 'arc' && Math.abs(c.sweep) >= FULL - 1e-9

export function pointAt(c: Curve, u: number): Vec {
  if (c.t === 'line') return lerp(c.a, c.b, u)
  return add(c.c, polar(c.start + c.sweep * u, c.r))
}

export const curveLength = (c: Curve) => (c.t === 'line' ? dist(c.a, c.b) : Math.abs(c.sweep) * c.r)

export function reverseCurve(c: Curve): Curve {
  if (c.t === 'line') return line(c.b, c.a)
  return { ...c, start: c.start + c.sweep, sweep: -c.sweep }
}

export function subCurve(c: Curve, u0: number, u1: number): Curve {
  if (c.t === 'line') return line(pointAt(c, u0), pointAt(c, u1))
  return { ...c, start: c.start + c.sweep * u0, sweep: c.sweep * (u1 - u0) }
}

/** 通過 a、b，並沿 perp(b-a) 方向凸出 sagitta 的圓弧。 */
export function arcFromBulge(a: Vec, b: Vec, sagitta: number): Curve {
  const half = dist(a, b) / 2
  const s = Math.abs(sagitta)
  if (s < 1e-6) return line(a, b)
  const sign = Math.sign(sagitta)
  const r = (half * half + s * s) / (2 * s)
  const n = vec(-(b.y - a.y) / (2 * half), (b.x - a.x) / (2 * half))
  const mid = lerp(a, b, 0.5)
  const c = add(mid, vec(n.x * sign * (s - r), n.y * sign * (s - r)))
  return { t: 'arc', c, r, start: angleOf(sub(a, c)), sweep: -sign * 4 * Math.atan(s / half) }
}

/** 角度在圓弧上的參數；不在範圍內時為 null。 */
export function arcParam(arc: Arc, angle: number, eps = 1e-9): number | null {
  const dir = Math.sign(arc.sweep) || 1
  let delta = ((angle - arc.start) * dir) % FULL
  if (delta < 0) delta += FULL
  if (FULL - delta < eps) delta = 0
  const total = Math.abs(arc.sweep)
  if (delta <= total + eps) return Math.min(1, delta / total)
  return null
}

export interface Nearest { p: Vec; u: number; d: number }

export function nearestOn(c: Curve, p: Vec): Nearest {
  if (c.t === 'line') {
    const d = sub(c.b, c.a)
    const u = clamp(dot(sub(p, c.a), d) / (dot(d, d) || 1), 0, 1)
    const q = lerp(c.a, c.b, u)
    return { p: q, u, d: dist(p, q) }
  }
  const u = arcParam(c, angleOf(sub(p, c.c)))
  if (u !== null) {
    const q = pointAt(c, u)
    return { p: q, u, d: dist(p, q) }
  }
  const [s, e] = [pointAt(c, 0), pointAt(c, 1)]
  const [ds, de] = [dist(p, s), dist(p, e)]
  return ds <= de ? { p: s, u: 0, d: ds } : { p: e, u: 1, d: de }
}

export function transform<G extends Geom>(g: G, pose: Pose): G
export function transform(g: Geom, pose: Pose): Geom {
  const f = (p: Vec) => toWorld(pose, p)
  switch (g.t) {
    case 'line': return line(f(g.a), f(g.b))
    case 'arc': return { ...g, c: f(g.c), start: g.start + pose.rot }
    case 'path': return { t: 'path', pts: g.pts.map(f) }
    case 'mark': return { t: 'mark', p: f(g.p) }
  }
}

export const toLocalGeom = <G extends Geom>(g: G, pose: Pose): G => transform(g, inversePose(pose))

export const curvesOf = (g: Geom): Curve[] => {
  if (g.t === 'mark') return []
  if (g.t === 'path') return g.pts.slice(1).map((p, i) => line(g.pts[i], p))
  return [g]
}

export function flatten(g: Geom, tol = FLATTEN_TOL): Vec[] {
  if (g.t === 'mark') return [g.p]
  if (g.t === 'path') return g.pts
  if (g.t === 'line') return [g.a, g.b]
  const step = 2 * Math.acos(Math.max(0, 1 - tol / g.r))
  const n = Math.max(2, Math.ceil(Math.abs(g.sweep) / step))
  return Array.from({ length: n + 1 }, (_, i) => pointAt(g, i / n))
}

/** 將首尾相接的封閉曲線鏈轉為多邊形。 */
export const flattenLoop = (loop: Curve[]): Vec[] => loop.flatMap((c) => flatten(c).slice(0, -1))

export function geomLength(g: Geom): number {
  return curvesOf(g).reduce((s, c) => s + curveLength(c), 0)
}

export function nearestOnGeom(g: Geom, p: Vec): number {
  if (g.t === 'mark') return dist(g.p, p)
  return Math.min(...curvesOf(g).map((c) => nearestOn(c, p).d))
}

/** 曲線在 u 處的單位切線方向。 */
export function tangentAt(c: Curve, u: number): Vec {
  if (c.t === 'line') {
    const d = sub(c.b, c.a)
    return vec(d.x / len(d), d.y / len(d))
  }
  const a = c.start + c.sweep * u
  const s = Math.sign(c.sweep)
  return vec(-Math.sin(a) * s, Math.cos(a) * s)
}

export const angleBetween = (a: Vec, b: Vec) => Math.abs(wrapAngle(angleOf(a) - angleOf(b)))
