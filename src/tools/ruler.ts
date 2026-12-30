import { add, angleOf, clamp, cross, dist, dot, polar, sub, toLocal, toWorld, wrapAngle, type Vec } from '../geometry/vec'

export const RULER_LENGTH = 15
export const RULER_WIDTH = 2.4

/** pos 為刻度 0 在作圖邊上的位置；尺身位於作圖邊的局部 +y 側。 */
export interface Ruler {
  pos: Vec
  rot: number
  /** 作圖邊上已對準的點，旋轉時以此為軸。 */
  pin: Vec | null
}

export type RulerPart = 'body' | 'start' | 'end'

/** slack：觸控時尺背與兩端向外放寬的範圍；作圖邊一側不放寬。 */
export function hitRuler(r: Ruler, p: Vec, slack = 0): RulerPart | null {
  const l = toLocal(r, p)
  const [out, knob] = [slack * 0.6, Math.max(1, Math.min(slack, RULER_LENGTH / 4))]
  if (l.y < -0.12 || l.y > RULER_WIDTH + out || l.x < -0.6 - out || l.x > RULER_LENGTH + 0.6 + out) return null
  if (l.x < knob) return 'start'
  if (l.x > RULER_LENGTH - knob) return 'end'
  return 'body'
}

export const edgePoint = (r: Ruler, t: number): Vec => toWorld(r, { x: t, y: 0 })

/** 平移時角度不變，因此可用來畫平行線。 */
export function moveRuler(r: Ruler, pos: Vec, points: Vec[], tol: number): Ruler {
  const zero = nearest(points, pos, tol)
  if (zero) return { ...r, pos: zero, pin: zero }
  const moved = { ...r, pos }
  let best: Vec | null = null
  let bestD = tol
  for (const p of points) {
    const l = toLocal(moved, p)
    if (l.x < 0 || l.x > RULER_LENGTH || Math.abs(l.y) >= bestD) continue
    ;[best, bestD] = [p, Math.abs(l.y)]
  }
  if (!best) return { ...moved, pin: null }
  const l = toLocal(moved, best)
  return { ...moved, pos: toWorld(moved, { x: 0, y: l.y }), pin: best }
}

/** 沿自身方向滑動，作圖邊所在直線不變。 */
export function slideRuler(r: Ruler, pos: Vec): Ruler {
  const dir = polar(r.rot)
  return { ...r, pos: add(r.pos, polar(r.rot, dot(sub(pos, r.pos), dir))) }
}

/** 繞 pivot 旋轉；作圖邊接近其他點時對準，使其精確通過兩點。 */
export function rotateRuler(r: Ruler, pivot: Vec, grabbed: Vec, pointer: Vec, points: Vec[], tol: number): { ruler: Ruler; aligned: Vec | null } {
  const turn = wrapAngle(angleOf(sub(pointer, pivot)) - angleOf(sub(grabbed, pivot)))
  const pivotT = toLocal(r, pivot).x
  const pointed = r.rot + turn
  let rot = pointed
  let best = tol
  let aligned: Vec | null = null
  for (const p of points) {
    const v = sub(p, pivot)
    const d = dist(p, pivot)
    if (d < 0.4) continue
    const along = dot(v, polar(pointed))
    const t = pivotT + along
    const off = Math.abs(cross(polar(pointed), v))
    if (t < -0.01 || t > RULER_LENGTH + 0.01 || off >= best) continue
    ;[best, aligned] = [off, p]
    const target = angleOf(v) + (along < 0 ? Math.PI : 0)
    rot = pointed + wrapAngle(target - pointed)
  }
  const pin = r.pin && dist(r.pin, pivot) < 1e-9 ? r.pin : aligned
  return { ruler: { rot, pin, pos: sub(pivot, polar(rot, pivotT)) }, aligned }
}

/** 游標靠近作圖邊時回傳刻度位置，供鉛筆沿邊畫線。 */
export function alongEdge(r: Ruler, p: Vec, tol: number): number | null {
  const l = toLocal(r, p)
  if (Math.abs(l.y) > tol || l.x < -tol || l.x > RULER_LENGTH + tol) return null
  return clamp(l.x, 0, RULER_LENGTH)
}

/** 作圖邊上最接近 t 且確實位於邊上的吸附點。 */
export function snapAlongEdge(r: Ruler, t: number, points: Vec[], tol: number): { t: number; snapped: boolean } {
  let best = t
  let bestD = tol
  for (const p of points) {
    const l = toLocal(r, p)
    if (Math.abs(l.y) > 1e-4 || l.x < -1e-4 || l.x > RULER_LENGTH + 1e-4) continue
    const d = Math.abs(l.x - t)
    if (d < bestD) [best, bestD] = [l.x, d]
  }
  return { t: best, snapped: bestD < tol }
}

function nearest(points: Vec[], p: Vec, tol: number): Vec | null {
  let best: Vec | null = null
  let bestD = tol
  for (const q of points) {
    const d = dist(p, q)
    if (d < bestD) [best, bestD] = [q, d]
  }
  return best
}
