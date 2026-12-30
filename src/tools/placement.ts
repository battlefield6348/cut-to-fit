import type { Line } from '../geometry/primitives'
import { corners, edges, type Region } from '../geometry/region'
import { add, angleOf, cross, dist, dot, len, norm, perp, scale, sub, toWorld, wrapAngle, type Pose, type Vec } from '../geometry/vec'
import type { Level } from '../level/types'
import type { Doc, Piece } from './drawing'

const MIN_EDGE = 0.6

export interface Anchors { points: Vec[]; lines: Line[] }

const longEdges = (r: Region) => edges(r).filter((e) => dist(e.a, e.b) > MIN_EDGE)
const worldLine = (pose: Pose, e: Line): Line => ({ t: 'line', a: toWorld(pose, e.a), b: toWorld(pose, e.b) })

/** 材料可靠上的對象：場景輪廓與其他材料。 */
export function anchorsFor(level: Level, doc: Doc, piece: Piece): Anchors {
  const others = doc.pieces.filter((q) => q.id !== piece.id)
  return {
    points: [...level.vertices, ...others.flatMap((q) => corners(q.region).map((c) => toWorld(q.pose, c)))],
    lines: [
      ...level.edges.filter((c) => c.t === 'line'),
      ...others.flatMap((q) => longEdges(q.region).map((e) => worldLine(q.pose, e))),
    ],
  }
}

/** 平移材料：優先角對角，其次邊貼邊（最多同時貼兩個方向）。 */
export function snapMove(piece: Piece, pos: Vec, anchors: Anchors, tol: number): { pose: Pose; pin: Vec | null } {
  const pose = { ...piece.pose, pos }
  const corner = alignCorners(corners(piece.region).map((v) => toWorld(pose, v)), anchors.points, tol)
  if (corner) return { pose: { ...pose, pos: add(pos, corner.shift) }, pin: corner.pin }

  const first = flushShift(piece, pose, anchors.lines, tol, null)
  if (!first) return { pose, pin: null }
  const slid = { ...pose, pos: add(pos, first.shift) }
  const second = flushShift(piece, slid, anchors.lines, tol, first.dir)
  if (!second) return { pose: slid, pin: null }
  // 第二次位移需沿第一條邊滑動，才不會破壞已貼齊的邊
  const slide = scale(first.dir, dot(second.shift, second.shift) / dot(second.shift, first.dir))
  return { pose: { ...slid, pos: add(slid.pos, slide) }, pin: null }
}

const MATCH = 0.02

/** 在可吸附的角對角位移中，選擇能同時對上最多角的一個；數量相同時取誤差較小者。 */
function alignCorners(own: Vec[], targets: Vec[], tol: number): { shift: Vec; pin: Vec } | null {
  const candidates = own
    .flatMap((c) => targets.map((pin) => ({ shift: sub(pin, c), pin })))
    .filter(({ shift }) => len(shift) < tol)
    .map((c) => {
      const gaps = own.map((v) => Math.min(...targets.map((t) => dist(add(v, c.shift), t)))).filter((d) => d < MATCH)
      return { ...c, matches: gaps.length, error: gaps.reduce((a, b) => a + b, 0) }
    })
  if (!candidates.length) return null
  return candidates.reduce((a, b) => {
    if (a.matches !== b.matches) return b.matches > a.matches ? b : a
    if (a.matches > 1) return b.error < a.error ? b : a
    return len(b.shift) < len(a.shift) ? b : a
  })
}

function flushShift(piece: Piece, pose: Pose, lines: Line[], tol: number, used: Vec | null): { shift: Vec; dir: Vec } | null {
  let best: { shift: Vec; dir: Vec } | null = null
  let bestD = tol
  for (const e of longEdges(piece.region).map((l) => worldLine(pose, l))) {
    const dir = norm(sub(e.b, e.a))
    if (used && Math.abs(cross(dir, used)) < 0.3) continue
    for (const l of lines) {
      const ld = sub(l.b, l.a)
      if (Math.abs(cross(dir, ld)) / len(ld) > 1e-4) continue
      const n = perp(dir)
      const off = dot(sub(l.a, e.a), n)
      const [s0, s1] = [dot(sub(l.a, e.a), dir), dot(sub(l.b, e.a), dir)]
      const overlap = Math.min(Math.max(s0, s1), dist(e.a, e.b)) - Math.max(Math.min(s0, s1), 0)
      if (overlap < 0.3 || Math.abs(off) >= bestD || Math.abs(off) < 1e-9) continue
      ;[best, bestD] = [{ shift: scale(n, off), dir }, Math.abs(off)]
    }
  }
  return best
}

const ROTATE_SNAP = 0.035 // 約 2°

/** 繞 pivot 旋轉材料；任一長邊與放樣線或水平垂直方向接近平行時對齊。 */
export function snapRotate(piece: Piece, pivot: Vec, turn: number, anchors: Anchors, snap: boolean): Pose {
  let adjust = 0
  if (snap) {
    const targets = [0, Math.PI / 2, ...anchors.lines.map((l) => angleOf(sub(l.b, l.a)))]
    let best = ROTATE_SNAP
    for (const e of longEdges(piece.region)) {
      const a = angleOf(sub(e.b, e.a)) + piece.pose.rot + turn
      for (const t of targets) {
        const d = wrapAngle((t - a) * 2) / 2
        if (Math.abs(d) < best) [adjust, best] = [d, Math.abs(d)]
      }
    }
  }
  const angle = turn + adjust
  const arm = sub(piece.pose.pos, pivot)
  const [c, s] = [Math.cos(angle), Math.sin(angle)]
  return { rot: piece.pose.rot + angle, pos: add(pivot, { x: arm.x * c - arm.y * s, y: arm.x * s + arm.y * c }) }
}
