import { arcParam, type Arc, type Curve, type Line } from './primitives'
import { add, angleOf, cross, dist, dot, len, lerp, perp, scale, sub, type Vec } from './vec'

export interface Hit { p: Vec; ua: number; ub: number }

const EPS = 1e-7

const paramIfInside = (u: number, length: number): number | null => {
  const e = EPS / (length || 1)
  if (u < -e || u > 1 + e) return null
  return Math.min(1, Math.max(0, u))
}

function lineLine(a: Line, b: Line): Hit[] {
  const da = sub(a.b, a.a)
  const db = sub(b.b, b.a)
  const den = cross(da, db)
  if (Math.abs(den) < 1e-10 * len(da) * len(db)) return []
  const w = sub(b.a, a.a)
  const ua = paramIfInside(cross(w, db) / den, len(da))
  const ub = paramIfInside(cross(w, da) / den, len(db))
  if (ua === null || ub === null) return []
  return [{ p: lerp(a.a, a.b, ua), ua, ub }]
}

function lineArc(l: Line, arc: Arc): Hit[] {
  const d = sub(l.b, l.a)
  const L = len(d)
  if (L < 1e-12) return []
  const dir = scale(d, 1 / L)
  const along = dot(sub(arc.c, l.a), dir)
  const foot = add(l.a, scale(dir, along))
  const h2 = arc.r * arc.r - dist(foot, arc.c) ** 2
  if (h2 < -EPS) return []
  const h = Math.sqrt(Math.max(0, h2))
  const offsets = h < 1e-9 ? [0] : [-h, h]
  return offsets.flatMap((o) => {
    const p = add(foot, scale(dir, o))
    const ua = paramIfInside((along + o) / L, L)
    const ub = arcParam(arc, angleOf(sub(p, arc.c)), EPS)
    return ua === null || ub === null ? [] : [{ p, ua, ub }]
  })
}

function arcArc(a: Arc, b: Arc): Hit[] {
  const D = dist(a.c, b.c)
  if (D < 1e-9 || D > a.r + b.r + EPS || D < Math.abs(a.r - b.r) - EPS) return []
  const x = (D * D + a.r * a.r - b.r * b.r) / (2 * D)
  const h = Math.sqrt(Math.max(0, a.r * a.r - x * x))
  const dir = scale(sub(b.c, a.c), 1 / D)
  const foot = add(a.c, scale(dir, x))
  const offsets = h < 1e-9 ? [0] : [-h, h]
  return offsets.flatMap((o) => {
    const p = add(foot, scale(perp(dir), o))
    const ua = arcParam(a, angleOf(sub(p, a.c)), EPS)
    const ub = arcParam(b, angleOf(sub(p, b.c)), EPS)
    return ua === null || ub === null ? [] : [{ p, ua, ub }]
  })
}

/** 兩曲線的交點；重合或平行的曲線不回傳交點。 */
export function intersect(a: Curve, b: Curve): Hit[] {
  if (a.t === 'line') return b.t === 'line' ? lineLine(a, b) : lineArc(a, b)
  if (b.t === 'arc') return arcArc(a, b)
  return lineArc(b, a).map(({ p, ua, ub }) => ({ p, ua: ub, ub: ua }))
}
