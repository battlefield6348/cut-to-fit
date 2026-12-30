import { arcFromBulge, line, type Curve } from '../geometry/primitives'
import type { Vec } from '../geometry/vec'
import type { Rng } from './rng'

export type TenonShape = 'rect' | 'slant' | 'tri' | 'trapezoid' | 'dovetail' | 'arc'

/** 榫頭兩側保留的平肩寬度。 */
const SHOULDER = 0.85

export interface JointSpec {
  shapes: TenonShape[]
  /** 斜口全長。 */
  length: number
  /** 榫頭木條相對斜口的傾斜（cot θ）；越深處，木條範圍越往起點側偏，負值則往終點側偏。 */
  skew: number
  /** 斜口上距起點 t、深入榫口木條 d 的位置。 */
  at: (t: number, d: number) => Vec
  /** 圓弧凸向榫口側所需的正負號。 */
  side: 1 | -1
}

/** 由斜口起點到終點的接合線，沒有榫頭時即為直線；空間不足以容納所有榫頭時回傳 null。 */
export function makeJoint(rng: Rng, { shapes, length, skew, at, side }: JointSpec): Curve[] | null {
  const depths = shapes.map(() => rng.range(1, 1.5))
  const drift = Math.max(0, ...depths) * Math.abs(skew)
  const first = SHOULDER + (skew < 0 ? drift : 0)
  const usable = length - SHOULDER * 2 - drift
  const slot = (usable - SHOULDER * (shapes.length - 1)) / shapes.length
  const out: Curve[] = []
  let cursor = 0
  for (const [i, shape] of shapes.entries()) {
    const least = shape === 'dovetail' || shape === 'tri' || shape === 'arc' ? 1.5 : 1.1
    if (slot < least) return null
    const width = rng.range(least, Math.min(2.6, slot))
    const start = first + (slot + SHOULDER) * i + rng.range(0, slot - width)
    const [from, to, ...tenon] = profile(rng, shape, width, depths[i])
    const place = ([t, d]: Point) => at(start + t, d)
    out.push(line(at(cursor, 0), place(from)))
    if (shape === 'arc') out.push(arcFromBulge(place(from), place(to), side * width * rng.range(0.35, 0.6)))
    else [from, ...tenon, to].reduce((p, q) => { out.push(line(place(p), place(q))); return q })
    cursor = start + to[0]
  }
  out.push(line(at(cursor, 0), at(length, 0)))
  return out
}

type Point = [t: number, depth: number]

/** 依序為榫頭根部起點、根部終點、其間的轉角。 */
function profile(rng: Rng, shape: TenonShape, w: number, d: number): Point[] {
  switch (shape) {
    case 'rect': return [[0, 0], [w, 0], [0, d], [w, d]]
    case 'slant': {
      const lean = rng.range(0.3, 0.7)
      return [[0, 0], [w, 0], [-lean, d], [w - lean, d]]
    }
    case 'tri': return [[0, 0], [w, 0], [w * rng.range(0.2, 0.7), d]]
    case 'trapezoid': return [[0, 0], [w + 0.2, 0], [w * rng.range(0.08, 0.18), d], [w, d * rng.range(0.7, 0.9)]]
    case 'dovetail': {
      const flare = rng.range(0.22, 0.32)
      return [[flare, 0], [w - flare, 0], [0, d], [w, d]]
    }
    case 'arc': return [[0, 0], [w, 0]]
  }
}
