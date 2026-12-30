export interface Vec {
  x: number
  y: number
}

/** 物件在世界座標（公分，y 向下）中的位置與方向。 */
export interface Pose {
  pos: Vec
  rot: number
}

export const vec = (x: number, y: number): Vec => ({ x, y })
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y })
export const scale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k })
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y
export const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x
export const len = (a: Vec) => Math.hypot(a.x, a.y)
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)
export const angleOf = (a: Vec) => Math.atan2(a.y, a.x)
export const polar = (angle: number, r = 1): Vec => ({ x: Math.cos(angle) * r, y: Math.sin(angle) * r })
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
export const perp = (a: Vec): Vec => ({ x: -a.y, y: a.x })
export const norm = (a: Vec): Vec => scale(a, 1 / (len(a) || 1))

export function rotate(a: Vec, angle: number): Vec {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c }
}

export const toWorld = (pose: Pose, p: Vec): Vec => add(rotate(p, pose.rot), pose.pos)
export const toLocal = (pose: Pose, p: Vec): Vec => rotate(sub(p, pose.pos), -pose.rot)

/** 讓世界座標套用後等同 toLocal(pose) 的姿態。 */
export const inversePose = (pose: Pose): Pose => ({ pos: rotate(scale(pose.pos, -1), -pose.rot), rot: -pose.rot })

/** 將角度差正規化至 (-π, π]。 */
export function wrapAngle(a: number): number {
  const w = a % (2 * Math.PI)
  if (w > Math.PI) return w - 2 * Math.PI
  if (w <= -Math.PI) return w + 2 * Math.PI
  return w
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
