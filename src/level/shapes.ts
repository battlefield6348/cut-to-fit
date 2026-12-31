import { arcFromBulge, line, type Curve } from '../geometry/primitives'
import { add, dist, norm, perp, scale, sub, vec, type Vec } from '../geometry/vec'
import type { Rng } from './rng'

export type BumpShape = 'rect' | 'tri' | 'irregular' | 'arc'
export type Feature =
  | { kind: 'bump'; shapes: BumpShape[]; count: number; recess: number }
  | { kind: 'jagged'; segments: number }
  | { kind: 'curved'; arcs: number }
  | { kind: 'stairs'; steps: number }

const polyline = (pts: Vec[]): Curve[] => pts.slice(1).map((p, i) => line(pts[i], p))

/** 將外框的一條直邊 a→b 改造成具有特徵的曲線鏈；內側為 perp(b-a) 方向。 */
export function decorate(rng: Rng, a: Vec, b: Vec, feature: Feature): Curve[] {
  const L = dist(a, b)
  const along = norm(sub(b, a))
  const inward = perp(along)
  /** 邊上距離 t、向內深度 d 的位置。 */
  const at = (t: number, d: number) => add(a, add(scale(along, t), scale(inward, d)))

  if (feature.kind === 'jagged') return polyline(jagged(rng, L, feature.segments).map((p) => at(p.x, p.y)))

  if (feature.kind === 'stairs') return polyline(stairs(rng, L, feature.steps).map((p) => at(p.x, p.y)))

  if (feature.kind === 'curved') {
    const breaks = divide(rng, L, feature.arcs).map((t) => at(t, 0))
    return breaks.slice(1).map((p, i) => {
      const chord = dist(breaks[i], p)
      return arcFromBulge(breaks[i], p, chord * rng.range(0.12, 0.3) * (rng.chance(0.5) ? 1 : -1))
    })
  }

  const margin = 1
  const slot = (L - margin * 2) / feature.count
  const out: Curve[] = []
  let cursor = a
  for (let i = 0; i < feature.count; i++) {
    const width = rng.range(1.3, Math.max(1.4, Math.min(3.4, slot - 0.7)))
    const t0 = margin + slot * i + rng.range(0, Math.max(0, slot - width))
    const depth = rng.range(1, 2.4) * (rng.chance(feature.recess) ? -1 : 1)
    const [p, q] = [at(t0, 0), at(t0 + width, 0)]
    out.push(line(cursor, p), ...bump(rng, rng.pick(feature.shapes), width, depth, (t, d) => at(t0 + t, d)))
    cursor = q
  }
  out.push(line(cursor, b))
  return out
}

function bump(rng: Rng, shape: BumpShape, w: number, d: number, at: (t: number, d: number) => Vec): Curve[] {
  switch (shape) {
    case 'rect':
      return polyline([at(0, 0), at(0, d), at(w, d), at(w, 0)])
    case 'tri':
      return polyline([at(0, 0), at(w * rng.range(0.2, 0.8), d), at(w, 0)])
    case 'irregular':
      return polyline([at(0, 0), at(w * rng.range(-0.1, 0.25), d * rng.range(0.7, 1)), at(w * rng.range(0.75, 1.1), d * rng.range(0.7, 1.2)), at(w, 0)])
    case 'arc':
      return [arcFromBulge(at(0, 0), at(w, 0), Math.sign(d) * w * rng.range(0.3, 0.7))]
  }
}

function divide(rng: Rng, L: number, n: number): number[] {
  const inner = Array.from({ length: n - 1 }, (_, i) => (L * (i + 1 + rng.range(-0.22, 0.22))) / n)
  return [0, ...inner, L]
}

function jagged(rng: Rng, L: number, segments: number): Vec[] {
  return divide(rng, L, segments).map((t, i) => vec(t, i === 0 || i === segments ? 0 : rng.range(-1.5, 1.5)))
}

/** 連續直角階梯：每階的凸角落在以該段為直徑的半圓上，必為 90°。 */
function stairs(rng: Rng, L: number, steps: number): Vec[] {
  const breaks = divide(rng, L, steps)
  return breaks.flatMap((t, i) => {
    if (i === steps) return [vec(t, 0)]
    const w = breaks[i + 1] - t
    const angle = rng.range(0.6, 0.97)
    return [vec(t, 0), vec(t + w * Math.cos(angle) ** 2, w * Math.cos(angle) * Math.sin(angle))]
  })
}

export type JointShape = 'line' | 'poly' | 'arc'

export function makeJoint(rng: Rng, a: Vec, b: Vec, shape: JointShape): Curve[] {
  if (shape === 'line') return [line(a, b)]
  if (shape === 'arc') return [arcFromBulge(a, b, dist(a, b) * rng.range(0.1, 0.22) * (rng.chance(0.5) ? 1 : -1))]
  const along = sub(b, a)
  const side = norm(perp(along))
  const mids = Array.from({ length: rng.int(1, 2) }, (_, i) => i)
  const pts = mids.map((i) => add(add(a, scale(along, (i + 1) / (mids.length + 1) + rng.range(-0.08, 0.08))), scale(side, rng.range(-1.6, 1.6))))
  return polyline([a, ...pts, b])
}
