import { circle, curveLength, FULL, nearestOn, pointAt, subCurve, transform, type Arc, type Curve } from '../geometry/primitives'
import { add, angleOf, clamp, dist, norm, perp, polar, scale, sub, vec, wrapAngle, type Vec } from '../geometry/vec'

export const COMPASS_MIN = 0.2
export const COMPASS_MAX = 14
const LEG = 7.8

export interface Compass { needle: Vec; angle: number; r: number }
export type CompassPart = 'needle' | 'tip' | 'head'

export const compassTip = (c: Compass): Vec => add(c.needle, polar(c.angle, c.r))

/** 兩腳等長，頂端位於兩腳尖連線的中垂線上；一律畫在較高的一側。 */
export function compassHead(c: Compass): Vec {
  const tip = compassTip(c)
  const mid = scale(add(c.needle, tip), 0.5)
  const n = norm(perp(sub(tip, c.needle)))
  const up = n.y > 0 ? scale(n, -1) : n
  return add(mid, scale(up, Math.sqrt(LEG * LEG - (c.r * c.r) / 4)))
}

export function hitCompass(c: Compass, p: Vec, tol: number): CompassPart | null {
  const head = compassHead(c)
  const tip = compassTip(c)
  const [dn, dt] = [dist(p, c.needle), dist(p, tip)]
  if (Math.min(dn, dt) < tol) return dn < dt ? 'needle' : 'tip'
  if (dist(p, head) < 1) return 'head'
  const onLeg = (foot: Vec) => nearestOn({ t: 'line', a: head, b: foot }, p).d < 0.35
  return onLeg(c.needle) || onLeg(tip) ? 'head' : null
}

/** 調整開口；筆尖直接落在指定點。 */
export function openTo(c: Compass, tip: Vec): Compass {
  const d = sub(tip, c.needle)
  return { ...c, angle: angleOf(d), r: clamp(dist(tip, c.needle), COMPASS_MIN, COMPASS_MAX) }
}

/** 將目前筆尖角度推進到游標方向，累加掃過的角度；滿一圈即封閉。 */
export function sweepTo(arc: Arc, pointer: Vec): Arc {
  const current = arc.start + arc.sweep
  const sweep = arc.sweep + wrapAngle(angleOf(sub(pointer, arc.c)) - current)
  if (Math.abs(sweep) >= FULL) return { ...circle(arc.c, arc.r), start: arc.start, sweep: Math.sign(sweep) * FULL }
  return { ...arc, sweep }
}

/** 輪廓轉印：針腳沿場景輪廓行走，筆腳保持固定相對方向，畫出平移後的同形輪廓。 */
export interface Trace {
  loop: Curve[]
  start: number
  at: number
}

const lengths = (loop: Curve[]) => loop.map(curveLength)
const total = (loop: Curve[]) => lengths(loop).reduce((a, b) => a + b, 0)

/** 輪廓上最接近 p 的弧長位置。 */
export function locate(loop: Curve[], p: Vec): { s: number; d: number } {
  let base = 0
  let best = { s: 0, d: Infinity }
  for (const c of loop) {
    const n = nearestOn(c, p)
    const L = curveLength(c)
    if (n.d < best.d) best = { s: base + n.u * L, d: n.d }
    base += L
  }
  return best
}

export function pointAtLength(loop: Curve[], s: number): Vec {
  const L = total(loop)
  let rest = ((s % L) + L) % L
  for (const c of loop) {
    const l = curveLength(c)
    if (rest <= l) return pointAt(c, rest / l)
    rest -= l
  }
  return pointAt(loop[0], 0)
}

const MAX_STEP = 1.5

/** 沿輪廓推進；單次位移過大（例如跨到對側輪廓）時忽略。 */
export function advanceTrace(t: Trace, pointer: Vec): Trace {
  const L = total(t.loop)
  const { s } = locate(t.loop, pointer)
  let delta = s - (((t.at % L) + L) % L)
  if (delta > L / 2) delta -= L
  if (delta < -L / 2) delta += L
  if (Math.abs(delta) > MAX_STEP) return t
  const at = clamp(t.at + delta, t.start - L, t.start + L)
  return { ...t, at }
}

/** 走過的輪廓，平移 offset 後的精確線段與圓弧。 */
export function traceCurves(t: Trace, offset: Vec): Curve[] {
  const L = total(t.loop)
  const [from, to] = [Math.min(t.start, t.at), Math.max(t.start, t.at)]
  const out: Curve[] = []
  for (let lap = Math.floor(from / L); lap * L < to; lap++) {
    let base = lap * L
    for (const c of t.loop) {
      const l = curveLength(c)
      const [u0, u1] = [clamp((from - base) / l, 0, 1), clamp((to - base) / l, 0, 1)]
      if ((u1 - u0) * l > 1e-4) out.push(transform(subCurve(c, u0, u1), { pos: vec(offset.x, offset.y), rot: 0 }))
      base += l
    }
  }
  return out
}
