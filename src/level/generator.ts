import { flattenLoop, line, pointAt, reverseCurve, transform, type Curve } from '../geometry/primitives'
import { bounds, makeRegion, transformRegion } from '../geometry/region'
import { add, angleOf, dist, polar, scale, toLocal, toWorld, vec, type Pose, type Vec } from '../geometry/vec'
import { createRng, type Rng } from './rng'
import { makeJoint, type TenonShape } from './shapes'
import { DIFFICULTIES, type Board, type Difficulty, type Level, type LevelType } from './types'
import { validateLevel } from './validator'

const MAX_ATTEMPTS = 500
/** 左片、放樣圖、右片之間的間隔。 */
const SPACING = 0.9

interface Recipe {
  /** lap：一根靠在另一根側邊；corner：兩根沿牆角相會。 */
  layout: 'lap' | 'corner'
  tenons: TenonShape[]
  /** 榫頭木條的寬度；牆角關卡為斜口長度。 */
  width: [number, number]
  /** 榫口可能在左片，也可能在右片。 */
  mirror: boolean
  /** 原始木條相對放樣圖的最大偏轉（弧度）。 */
  tilt: number
}

function recipeFor(type: LevelType, d: Difficulty, rng: Rng): Recipe {
  const base = { layout: 'lap' as const, width: [3.5, 4.3] as [number, number], mirror: d >= 2, tilt: d >= 3 ? 0.3 : 0 }
  const wide = { ...base, width: [5, 5.8] as [number, number] }
  const straight: TenonShape[] = ['rect', 'slant', 'tri', 'trapezoid']
  switch (type) {
    case 'A': return { ...base, tenons: ['rect'] }
    case 'B': return { ...base, tenons: ['slant'] }
    case 'C': return { ...base, tenons: ['tri'] }
    case 'D': return { ...base, tenons: ['dovetail'] }
    case 'E': return { ...base, tenons: ['trapezoid'] }
    case 'F': return { ...base, tenons: ['arc'] }
    case 'G': return { ...wide, tenons: [rng.pick(straight), rng.pick(straight)] }
    case 'I': return { ...base, layout: 'corner', width: [4.4, 5.4], tenons: [] }
    case 'J': return { ...base, layout: 'corner', width: [5.6, 6.4], tenons: [rng.pick<TenonShape>(['rect', 'slant', 'tri', 'dovetail', 'arc'])] }
    case 'H': return { ...wide, tenons: rng.shuffle<TenonShape>(['arc', rng.pick<TenonShape>(['slant', 'tri', 'dovetail'])]) }
  }
}

/**
 * 合併後的外形。接合邊一律在 x = 0，由上往下；榫口木條（host）在負 x 側，榫頭木條（guest）在正 x 側。
 */
interface Layout {
  corners: Vec[]
  /** 外框中屬於 guest 的邊：起點與終點索引（不含）。 */
  guest: [number, number]
  /** 接合邊的上緣與長度。 */
  top: number
  contact: number
  skew: number
  axes: { host: Vec; guest: Vec }
  /** host 是否也需要切斜口。 */
  hostSpare: boolean
  walls: Vec[][]
  rot: number
}

/** 一根木條斜靠在另一根側邊：一根開榫口，另一根切斜口並留榫頭。 */
function lapLayout(rng: Rng, recipe: Recipe): Layout {
  const theta = rng.range(0.85, 1.15)
  const hostWidth = rng.range(3, 3.8)
  const contact = rng.range(...recipe.width) / Math.sin(theta)
  const half = (contact + rng.range(4.5, 6)) / 2
  const top = -half + rng.range(1.5, half * 2 - contact - 1.8)
  const axis = vec(Math.sin(theta), Math.cos(theta))
  const reach = rng.range(4, 5.5)
  const [a, b] = [vec(0, top), vec(0, top + contact)]
  return {
    corners: [
      vec(-hostWidth, -half), vec(0, -half), a, add(a, scale(axis, contact * axis.y + reach)),
      add(b, scale(axis, reach)), b, vec(0, half), vec(-hostWidth, half),
    ],
    guest: [2, 5], top, contact, skew: axis.y / axis.x, axes: { host: vec(0, 1), guest: axis },
    hostSpare: false, walls: [], rot: rng.range(0.3, 0.5),
  }
}

/** 兩根木條各沿一面牆，在牆角相會；寬度不同時，斜口不會剛好平分夾角。 */
function cornerLayout(rng: Rng, recipe: Recipe): Layout {
  const contact = rng.range(...recipe.width)
  const arm = () => { const phi = rng.range(2.1, 2.45); return vec(Math.sin(phi), Math.cos(phi)) }
  const [guest, mirrored] = [arm(), arm()]
  const host = vec(-mirrored.x, mirrored.y)
  const [reachGuest, reachHost] = [rng.range(5, 6.5), rng.range(5, 6.5)]
  const [inner, outer] = [vec(0, 0), vec(0, contact)]
  const [guestEnd, hostEnd] = [scale(guest, reachGuest), scale(host, reachHost)]
  const ceiling = Math.min(guestEnd.y, hostEnd.y) - 1.2
  const ridge = vec(0, ceiling)
  return {
    corners: [
      inner, guestEnd, add(outer, scale(guest, reachGuest - contact * guest.y)),
      outer, add(outer, scale(host, reachHost - contact * host.y)), hostEnd,
    ],
    guest: [0, 3], top: 0, contact, skew: guest.y / guest.x, axes: { host, guest },
    hostSpare: true, walls: [[inner, ridge, vec(hostEnd.x, ceiling), hostEnd], [inner, guestEnd, vec(guestEnd.x, ceiling), ridge]], rot: rng.range(-0.08, 0.08),
  }
}

/** 產生單一候選場景；不保證合法，須經 validateLevel。 */
function buildCandidate(rng: Rng, recipe: Recipe): Omit<Level, 'code' | 'difficulty' | 'type' | 'rejected'> | null {
  const side = recipe.mirror && rng.chance(0.5) ? -1 : 1
  const flip = (p: Vec) => vec(side * p.x, p.y)
  const layout = (recipe.layout === 'lap' ? lapLayout : cornerLayout)(rng, recipe)
  const { top, contact, skew } = layout
  const joint = makeJoint(rng, { shapes: recipe.tenons, length: contact, skew, at: (t, d) => flip(vec(-d, top + t)), side })
  if (!joint) return null

  const pose: Pose = { pos: vec(0, 0), rot: side * layout.rot }
  const place = (c: Curve) => transform(c, pose)
  const corners = layout.corners.map(flip)
  const outline = corners.map((p, i) => line(p, corners[(i + 1) % corners.length]))
  const [from, to] = layout.guest
  const region = (loop: Curve[]) => makeRegion(flattenLoop(loop.map(place)))
  const spare = () => rng.range(0.8, 1.8)
  const plank = (loop: Curve[], axis: Vec, extra: number, entry = axis): Plank =>
    ({ region: region(loop), axis: pose.rot + angleOf(flip(axis)), spare: extra, entry: polar(pose.rot + angleOf(flip(entry))) })
  const host = plank([...outline.slice(0, from), ...joint, ...outline.slice(to)], layout.axes.host, layout.hostSpare ? spare() : 0,
    // 靠著牆的木條沿牆滑入；榫口木條沒有牆，從側面推入
    layout.walls.length ? layout.axes.host : vec(-1, 0))
  const guest = plank([...outline.slice(from, to), ...[...joint].reverse().map(reverseCurve)], layout.axes.guest, spare())
  const planks = side === 1 ? [host, guest] : [guest, host]
  const edges = [...outline, ...joint].map(place)
  const walls = layout.walls.map((w) => transformRegion(makeRegion(w.map(flip)), pose))

  return arrange({
    outline: outline.map(place), joint: joint.map(place), edges,
    vertices: uniquePoints(edges.map((c) => pointAt(c, 0))),
    target: region(outline),
    zones: planks.map((p, board) => ({ board, region: p.region })),
    boards: planks.map((p) => makeBoard(rng, p, recipe.tilt)),
    walls: side === 1 ? walls : walls.reverse(),
  })
}

const uniquePoints = (pts: Vec[]) => pts.filter((p, i) => pts.findIndex((q) => dist(p, q) < 1e-6) === i)

interface Plank { region: Vec[][]; axis: number; spare: number; entry: Vec }

/** 寬度與遠端皆為成品尺寸，只在接合端多留 spare，玩家因此只需處理接合處。 */
function makeBoard(rng: Rng, { region, axis, spare, entry }: Plank, tilt: number): Board {
  const { min, max } = bounds(region.flat().map((p) => toLocal({ pos: vec(0, 0), rot: axis }, p)))
  const [hl, hw] = [(max.x - min.x + spare) / 2, (max.y - min.y) / 2]
  const home: Pose = { pos: toWorld({ pos: vec(0, 0), rot: axis }, vec(max.x - hl, (min.y + max.y) / 2)), rot: axis }
  return {
    region: makeRegion([vec(-hl, -hw), vec(hl, -hw), vec(hl, hw), vec(-hl, hw)]),
    pose: { pos: vec(0, 0), rot: axis + rng.range(-tilt, tilt) },
    home,
    entry,
  }
}

/** 放樣圖置中，左右兩側各放一片木條。 */
function arrange<T extends Pick<Level, 'outline' | 'joint' | 'edges' | 'vertices' | 'target' | 'zones' | 'boards' | 'walls'>>(s: T): T {
  const { min, max } = bounds([s.target, ...s.walls].flat(2))
  const shift: Pose = { pos: vec(-(min.x + max.x) / 2, -(min.y + max.y) / 2), rot: 0 }
  const reach = (max.x - min.x) / 2 + SPACING
  const move = (cs: Curve[]) => cs.map((c) => transform(c, shift))
  return {
    ...s,
    outline: move(s.outline),
    joint: move(s.joint),
    edges: move(s.edges),
    vertices: s.vertices.map((v) => add(v, shift.pos)),
    target: transformRegion(s.target, shift),
    zones: s.zones.map((z) => ({ ...z, region: transformRegion(z.region, shift) })),
    walls: s.walls.map((w) => transformRegion(w, shift)),
    boards: s.boards.map((b, i) => {
      // 木條對稱於自身中心，外接框半寬即為所需距離
      const halfWidth = bounds(transformRegion(b.region, { pos: vec(0, 0), rot: b.pose.rot }).flat()).max.x
      return { ...b, home: { ...b.home, pos: add(b.home.pos, shift.pos) }, pose: { ...b.pose, pos: vec((i ? 1 : -1) * (reach + halfWidth), 0) } }
    }),
  }
}

export interface LevelRequest { difficulty: Difficulty; seed: string; type?: LevelType }

/** 同一 difficulty + seed 必定得到同一關卡。type 只供測試指定類型。 */
export function generateLevel({ difficulty, seed, type }: LevelRequest): Level {
  const chosen = type ?? createRng(`${difficulty}:${seed}:type`).pick(DIFFICULTIES[difficulty].types)
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = createRng(`${difficulty}:${seed}:${chosen}:${attempt}`)
    const candidate = buildCandidate(rng, recipeFor(chosen, difficulty, rng))
    if (!candidate) continue
    const level: Level = {
      ...candidate,
      code: formatCode(difficulty, seed), difficulty, type: chosen, rejected: attempt,
    }
    if (validateLevel(level).length === 0) return level
  }
  throw new Error(`無法生成合法關卡：${difficulty}-${seed} (${chosen})`)
}

export const formatCode = (difficulty: Difficulty, seed: string) => `${difficulty}-${seed}`

/** 解析「難度-種子」；省略難度時使用 fallback。 */
export function parseCode(text: string, fallback: Difficulty): { difficulty: Difficulty; seed: string } | null {
  const m = /^#?(?:([1-5])-)?([0-9A-Z]{1,12})$/.exec(text.trim().toUpperCase())
  return m && { difficulty: m[1] ? (Number(m[1]) as Difficulty) : fallback, seed: m[2] }
}

export const randomSeed = () => Math.floor(Math.random() * 0x1000000).toString(16).toUpperCase().padStart(6, '0')
