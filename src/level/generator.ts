import { arcFromBulge, circle, flattenLoop, line, pointAt, reverseCurve, transform, type Curve } from '../geometry/primitives'
import { bounds, components, difference, intersection, makeRegion, transformRegion } from '../geometry/region'
import { add, angleOf, dist, polar, scale, toLocal, toWorld, vec, type Pose, type Vec } from '../geometry/vec'
import { createRng, type Rng } from './rng'
import { makeJoint, type TenonShape } from './shapes'
import { DIFFICULTIES, type Board, type Corner, type Difficulty, type Level, type LevelType } from './types'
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
  /** 接縫中間有管線穿過，兩片各挖半圓。 */
  pipe?: boolean
  /** 兩片寬度的倍數範圍；未指定時寬度相近。 */
  uneven?: [number, number]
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
    case 'K': return { ...base, layout: 'corner', width: [5.6, 6.4], tenons: [], pipe: true }
    case 'L': return { ...base, layout: 'corner', width: [5.2, 5.9], tenons: [], uneven: [1.5, 2] }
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
  corner?: Corner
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

/** 兩片共用同一道斜口，斜口與木條的夾角越小，木條就越窄；由寬度倍數與牆角反推兩片的方向。 */
function unevenArms(rng: Rng, times: [number, number]): [number, number] {
  const [ratio, corner] = [rng.range(...times), rng.range(1.45, 1.75)]
  const narrow = Math.atan2(Math.sin(corner), ratio + Math.cos(corner))
  return [Math.PI - narrow, Math.PI - (corner - narrow)]
}

/** 兩根木條各沿一面牆，在牆角相會；寬度不同時，斜口不會剛好平分夾角。 */
function cornerLayout(rng: Rng, recipe: Recipe, corner: Corner): Layout {
  const contact = rng.range(...recipe.width)
  const arm = (phi: number) => vec(Math.sin(phi), Math.cos(phi))
  const [guest, mirrored] = (recipe.uneven ? unevenArms(rng, recipe.uneven) : [rng.range(2.1, 2.45), rng.range(2.1, 2.45)]).map(arm)
  const host = vec(-mirrored.x, mirrored.y)
  const [reachGuest, reachHost] = [rng.range(5, 6.5), rng.range(5, 6.5)]
  const [inner, outer] = [vec(0, 0), vec(0, contact)]
  const [guestEnd, hostEnd] = [scale(guest, reachGuest), scale(host, reachHost)]
  const [guestFar, hostFar] = [add(outer, scale(guest, reachGuest - contact * guest.y)), add(outer, scale(host, reachHost - contact * host.y))]
  // 外牆角的牆在兩片木條之間，內牆角的牆在木條外側；木條本身的幾何相同
  const [apex, hostSide, guestSide, back] = corner === 'outer'
    ? [inner, hostEnd, guestEnd, Math.min(guestEnd.y, hostEnd.y) - 1.2]
    : [outer, hostFar, guestFar, contact + 1.2]
  const ridge = vec(0, back)
  return {
    corners: [
      inner, guestEnd, guestFar,
      outer, hostFar, hostEnd,
    ],
    guest: [0, 3], top: 0, contact, skew: guest.y / guest.x, axes: { host, guest },
    hostSpare: true, corner, walls: [[apex, ridge, vec(hostSide.x, back), hostSide], [apex, guestSide, vec(guestSide.x, back), ridge]],
    rot: rng.range(-0.08, 0.08),
  }
}

/** 管線圓心落在接縫上；兩片的切線各自繞過管線的一側。 */
function pipeJoint(rng: Rng, length: number, side: 1 | -1) {
  const r = rng.range(0.9, 1.25)
  const mid = length * rng.range(0.42, 0.58)
  const [from, to] = [vec(0, mid - r), vec(0, mid + r)]
  const joint = [line(vec(0, 0), from), line(to, vec(0, length))]
  const around = (bulge: number) => [joint[0], arcFromBulge(from, to, bulge), joint[1]]
  return { joint, hostCut: around(side * r), guestCut: around(-side * r), pipe: circle(vec(0, mid), r) }
}

/** 產生單一候選場景；不保證合法，須經 validateLevel。 */
function buildCandidate(rng: Rng, recipe: Recipe, corner: Corner): Omit<Level, 'code' | 'difficulty' | 'type' | 'rejected'> | null {
  const side = recipe.mirror && rng.chance(0.5) ? -1 : 1
  const flip = (p: Vec) => vec(side * p.x, p.y)
  const layout = recipe.layout === 'lap' ? lapLayout(rng, recipe) : cornerLayout(rng, recipe, corner)
  const { top, contact, skew } = layout
  const plain = recipe.pipe ? null : makeJoint(rng, { shapes: recipe.tenons, length: contact, skew, at: (t, d) => flip(vec(-d, top + t)), side })
  if (!recipe.pipe && !plain) return null
  const { joint, hostCut, guestCut, pipe } = plain
    ? { joint: plain, hostCut: plain, guestCut: plain, pipe: undefined }
    : pipeJoint(rng, contact, side)

  const pose: Pose = { pos: vec(0, 0), rot: side * layout.rot }
  const place = (c: Curve) => transform(c, pose)
  const corners = layout.corners.map(flip)
  const outline = corners.map((p, i) => line(p, corners[(i + 1) % corners.length]))
  const [from, to] = layout.guest
  const region = (loop: Curve[]) => makeRegion(flattenLoop(loop.map(place)))
  const spare = () => rng.range(0.8, 1.8)
  const plank = (loop: Curve[], cut: Curve[], axis: Vec, extra: number, entry = axis): Plank =>
    ({ region: region(loop), whole: region(outline), cut: cut.map(place), axis: pose.rot + angleOf(flip(axis)), spare: extra, entry: polar(pose.rot + angleOf(flip(entry))) })
  const host = plank([...outline.slice(0, from), ...hostCut, ...outline.slice(to)], hostCut, layout.axes.host, layout.hostSpare ? spare() : 0,
    // 靠著牆的木條沿牆滑入；榫口木條沒有牆，從側面推入
    layout.walls.length ? layout.axes.host : vec(-1, 0))
  const guest = plank([...outline.slice(from, to), ...[...guestCut].reverse().map(reverseCurve)], guestCut, layout.axes.guest, spare())
  const planks = side === 1 ? [host, guest] : [guest, host]
  const edges = [...new Set([...outline, ...hostCut, ...guestCut])].map(place)
  const walls = layout.walls.map((w) => transformRegion(makeRegion(w.map(flip)), pose))

  return arrange({
    outline: outline.map(place), joint: joint.map(place), edges,
    vertices: uniquePoints(edges.map((c) => pointAt(c, 0))),
    pipe: pipe && transform(pipe, pose),
    target: pipe ? difference(region(outline), region([hostCut[1], reverseCurve(guestCut[1])])) : region(outline),
    zones: planks.map((p, board) => ({ board, region: p.region, cut: p.cut })),
    boards: planks.map((p) => makeBoard(rng, p, recipe.tilt)),
    corner: layout.corner,
    walls: side === 1 ? walls : walls.reverse(),
  })
}

const uniquePoints = (pts: Vec[]) => pts.filter((p, i) => pts.findIndex((q) => dist(p, q) < 1e-6) === i)

interface Plank { region: Vec[][]; whole: Vec[][]; cut: Curve[]; axis: number; spare: number; entry: Vec }

/**
 * 寬度與遠端皆為成品尺寸，只在接合端加長，玩家因此只需處理接合處。
 * 長度足以沿著木條一路通到外形的另一側，接縫怎麼走由玩家決定。
 */
function makeBoard(rng: Rng, { region, whole, axis, spare, entry }: Plank, tilt: number): Board {
  const frame: Pose = { pos: vec(0, 0), rot: axis }
  const local = (r: Vec[][]) => r.map((p) => p.map((v) => toLocal(frame, v)))
  const { min: near, max } = bounds(local(region).flat())
  const lane = makeRegion([vec(near.x - 30, near.y + 0.01), vec(max.x, near.y + 0.01), vec(max.x, max.y - 0.01), vec(near.x - 30, max.y - 0.01)])
  const through = components(intersection(lane, makeRegion(local(whole)[0]))).map((r) => bounds(r.flat())).filter((b) => b.max.x > max.x - 0.1)
  const min = vec(Math.min(near.x, ...through.map((b) => b.min.x)), near.y)
  const [hl, hw] = [(max.x - min.x + spare) / 2, (max.y - min.y) / 2]
  const home: Pose = { pos: toWorld(frame, vec(max.x - hl, (min.y + max.y) / 2)), rot: axis }
  return {
    region: makeRegion([vec(-hl, -hw), vec(hl, -hw), vec(hl, hw), vec(-hl, hw)]),
    pose: { pos: vec(0, 0), rot: axis + rng.range(-tilt, tilt) },
    home,
    entry,
  }
}

/** 放樣圖置中，左右兩側各放一片木條。 */
function arrange<T extends Pick<Level, 'outline' | 'joint' | 'pipe' | 'edges' | 'vertices' | 'target' | 'zones' | 'boards' | 'walls'>>(s: T): T {
  const { min, max } = bounds([s.target, ...s.walls].flat(2))
  const shift: Pose = { pos: vec(-(min.x + max.x) / 2, -(min.y + max.y) / 2), rot: 0 }
  const reach = (max.x - min.x) / 2 + SPACING
  const move = (cs: Curve[]) => cs.map((c) => transform(c, shift))
  return {
    ...s,
    outline: move(s.outline),
    joint: move(s.joint),
    pipe: s.pipe && transform(s.pipe, shift),
    edges: move(s.edges),
    vertices: s.vertices.map((v) => add(v, shift.pos)),
    target: transformRegion(s.target, shift),
    zones: s.zones.map((z) => ({ ...z, region: transformRegion(z.region, shift), cut: move(z.cut) })),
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
  // 獨立的亂數來源，不影響木條的形狀
  const corner = createRng(`${difficulty}:${seed}:corner`).pick<Corner>(['outer', 'inner'])
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const rng = createRng(`${difficulty}:${seed}:${chosen}:${attempt}`)
    const candidate = buildCandidate(rng, recipeFor(chosen, difficulty, rng), corner)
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
