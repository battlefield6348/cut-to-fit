import { circle, flattenLoop, line, nearestOn, pointAt, reverseCurve, transform, type Curve } from '../geometry/primitives'
import { bounds, contains, difference, makeRegion, offset, transformRegion, union, type Region } from '../geometry/region'
import { add, dist, lerp, norm, perp, scale, sub, vec, type Pose, type Vec } from '../geometry/vec'
import { createRng, type Rng } from './rng'
import { decorate, makeJoint, type BumpShape, type Feature, type JointShape } from './shapes'
import { DIFFICULTIES, type Board, type Difficulty, type Level, type LevelType, type Zone } from './types'
import { validateLevel } from './validator'

const WALL_THICKNESS = 0.95
const PIPE_CLEARANCE = 0.85
const MAX_ATTEMPTS = 500

interface Recipe {
  width: [number, number]
  height: [number, number]
  /** 被推移的外框角數量，形成斜牆。 */
  slants: number
  /** 沒有牆的邊（0 上、1 右、2 下、3 左）。 */
  open: number[]
  features: Feature[]
  pipes: number
  joint?: JointShape
  /** 整個場景的旋轉範圍（弧度）。 */
  tilt: number
}

function recipeFor(type: LevelType, d: Difficulty, rng: Rng): Recipe {
  const base: Recipe = { width: [8, 11], height: [7, 9.5], slants: 1, open: [2], features: [], pipes: 0, tilt: d >= 3 ? 0.18 : 0 }
  const anyShape: BumpShape[] = ['rect', 'tri', 'irregular']
  const bump = (count: number, shapes: BumpShape[], recess = 0): Feature => ({ kind: 'bump', shapes, count, recess })
  switch (type) {
    case 'A': return base
    case 'B': return { ...base, slants: 3, open: rng.pick([[1, 2], [2, 3]]) }
    case 'C':
      if (d <= 2) return { ...base, slants: rng.int(0, 1), features: [bump(1, anyShape)] }
      return { ...base, slants: 2, features: [bump(rng.int(1, 2), anyShape, 0.25), bump(1, anyShape)] }
    case 'D':
      if (d <= 3) return { ...base, pipes: 1, features: rng.chance(0.3) ? [bump(1, ['arc'])] : [] }
      return { ...base, slants: 2, pipes: 2, features: [bump(1, ['arc', 'rect'])] }
    case 'E':
      if (d <= 2) return { ...base, slants: 0, features: [{ kind: 'jagged', segments: 3 }] }
      return { ...base, features: [{ kind: 'jagged', segments: rng.int(4, 5) }, { kind: 'jagged', segments: 3 }] }
    case 'F':
      if (d <= 3) return { ...base, slants: rng.int(0, 1), features: [{ kind: 'curved', arcs: 1 }] }
      return { ...base, features: [{ kind: 'curved', arcs: rng.int(2, 3) }, bump(1, anyShape, 0.3)] }
    case 'G':
      if (d <= 3) return { ...base, width: [10, 12], joint: rng.pick(['line', 'poly', 'arc'] as const) }
      return { ...base, width: [10.5, 12], slants: 2, joint: rng.pick(['poly', 'arc'] as const), features: [bump(1, [...anyShape, 'arc'])] }
    case 'I':
      if (d <= 3) return { ...base, slants: d - 2, features: [{ kind: 'stairs', steps: d + 1 }] }
      return { ...base, features: [{ kind: 'stairs', steps: rng.int(4, 5) }, { kind: 'stairs', steps: 3 }] }
    case 'H': {
      const compound: Recipe = {
        ...base, width: [9.5, 12], height: [8.5, 10.5], slants: 2, pipes: 1, open: rng.chance(0.5) ? [2] : [],
        features: [bump(1, anyShape, 0.5), rng.pick<Feature>([{ kind: 'jagged', segments: 3 }, { kind: 'curved', arcs: 1 }, bump(1, ['arc'])])],
      }
      if (d <= 4) return compound
      return {
        ...compound, width: [11, 13], pipes: rng.int(1, 2),
        features: [...compound.features, bump(1, anyShape, 0.5)],
        joint: rng.chance(0.4) ? rng.pick(['line', 'poly', 'arc'] as const) : undefined,
      }
    }
  }
}

interface Side { curves: Curve[]; wall: boolean }

/** 產生單一候選場景；不保證合法，須經 validateLevel。 */
function buildCandidate(rng: Rng, recipe: Recipe): Omit<Level, 'code' | 'difficulty' | 'type' | 'rejected'> | null {
  const [w, h] = [rng.range(...recipe.width), rng.range(...recipe.height)]
  const quad = [vec(-w / 2, -h / 2), vec(w / 2, -h / 2), vec(w / 2, h / 2), vec(-w / 2, h / 2)]
  for (const i of rng.shuffle([0, 1, 2, 3]).slice(0, recipe.slants)) {
    const inward = rng.range(1, 3)
    // 只往單軸內縮，讓相鄰兩面牆中只有一面傾斜
    if (rng.chance(0.5)) quad[i] = vec(quad[i].x - Math.sign(quad[i].x) * inward, quad[i].y)
    else quad[i] = vec(quad[i].x, quad[i].y - Math.sign(quad[i].y) * inward)
  }

  const splitTop = lerp(quad[0], quad[1], rng.range(0.38, 0.62))
  const splitBottom = lerp(quad[2], quad[3], rng.range(0.38, 0.62))
  const loop = recipe.joint
    ? [quad[0], splitTop, quad[1], quad[2], splitBottom, quad[3]]
    : quad
  const sideOf = recipe.joint ? [0, 0, 1, 2, 2, 3] : [0, 1, 2, 3]
  const isWall = (i: number) => !recipe.open.includes(sideOf[i])

  const decorated = new Map<number, Feature>()
  const wallSides = rng.shuffle(loop.map((_, i) => i).filter(isWall))
  // 長邊優先，避免特徵擠在被接合線切短的邊
  wallSides.sort((i, j) => Number(sideLength(loop, j) > 6) - Number(sideLength(loop, i) > 6))
  recipe.features.forEach((f, i) => { if (i < wallSides.length) decorated.set(wallSides[i], f) })

  const pose: Pose = { pos: vec(0, 0), rot: rng.range(-recipe.tilt, recipe.tilt) }
  const place = (c: Curve) => transform(c, pose)
  const sides: Side[] = loop.map((a, i) => {
    const b = loop[(i + 1) % loop.length]
    const f = decorated.get(i)
    return { curves: (f ? decorate(rng, a, b, f) : [line(a, b)]).map(place), wall: isWall(i) }
  })
  const joint = recipe.joint ? makeJoint(rng, splitTop, splitBottom, recipe.joint).map(place) : []
  const curvesAt = (...idx: number[]) => idx.flatMap((i) => sides[i].curves)
  const zoneLoops = recipe.joint
    ? [[...curvesAt(0), ...joint, ...curvesAt(4, 5)], [...curvesAt(1, 2, 3), ...[...joint].reverse().map(reverseCurve)]]
    : [curvesAt(0, 1, 2, 3)]

  const outline = curvesAt(...loop.map((_, i) => i))
  const obstacles = placePipes(rng, recipe.pipes, [...outline, ...joint], makeRegion(flattenLoop(outline)))
  if (obstacles.length < recipe.pipes) return null
  const pipes: Region = obstacles.flatMap((o) => makeRegion(flattenLoop(o)))
  const target = difference(makeRegion(flattenLoop(outline)), pipes)
  const zones: Zone[] = zoneLoops.map((l, board) => ({ board, region: difference(makeRegion(flattenLoop(l)), pipes) }))
  const walls = buildWalls(sides, makeRegion(flattenLoop(outline)))
  const joints = [...outline, ...joint]

  return centerScene({
    outline, obstacles, joint, target, zones, walls,
    solids: union(walls, pipes),
    edges: [...joints, ...obstacles.flat()],
    vertices: uniquePoints(joints.map((c) => pointAt(c, 0)).concat(joint.map((c) => pointAt(c, 1)))),
    boards: zones.map((z) => makeBoard(rng, z, pose.rot, recipe.tilt)),
  })
}

/** 圓柱與邊界、彼此之間保留可供裁切的寬度；放不下時回傳數量不足，候選場景作廢。 */
function placePipes(rng: Rng, count: number, borders: Curve[], inner: Region): Curve[][] {
  const box = bounds(inner.flat())
  const pipes: Curve[] = []
  for (let tries = 0; tries < 60 && pipes.length < count; tries++) {
    const c = vec(rng.range(box.min.x, box.max.x), rng.range(box.min.y, box.max.y))
    const r = rng.range(0.7, 1.7)
    const clear = [...borders, ...pipes].every((b) => nearestOn(b, c).d > r + PIPE_CLEARANCE)
    if (clear && contains(inner, c)) pipes.push(circle(c, r))
  }
  return pipes.map((p) => [p])
}

const sideLength = (loop: Vec[], i: number) => dist(loop[i], loop[(i + 1) % loop.length])

const uniquePoints = (pts: Vec[]) => pts.filter((p, i) => pts.findIndex((q) => dist(p, q) < 1e-6) === i)

/** 由外框向外長出等厚牆體、填實凸出物內部，再沿開放邊切齊。 */
function buildWalls(sides: Side[], inner: Region): Region {
  const FILL = 1.8
  const ring = difference(offset(inner, WALL_THICKNESS), inner)
  // 聯集原本的環：閉運算會在內孔銳角處回長過頭而吃進牆體
  const solid = difference(union(ring, offset(offset(ring, FILL), -FILL)), inner)
  const openings = sides.filter((s) => !s.wall).flatMap((s) => {
    const [a, b] = [pointAt(s.curves[0], 0), pointAt(s.curves[s.curves.length - 1], 1)]
    // 須超過 offset 的斜接上限（4 倍），否則尖角外側會留下懸空碎牆
    const along = scale(norm(sub(b, a)), WALL_THICKNESS * 4.5)
    const outward = scale(perp(along), -1)
    const [from, to] = [sub(a, along), add(b, along)]
    return makeRegion([from, to, add(to, outward), add(from, outward)])
  })
  return difference(solid, openings)
}

/** 場景置於左側、材料置於右側，全部共用同一世界座標。 */
function centerScene<T extends Pick<Level, 'outline' | 'obstacles' | 'joint' | 'edges' | 'vertices' | 'target' | 'zones' | 'walls' | 'solids' | 'boards'>>(s: T): T {
  const box = bounds([...s.walls.flat(), ...s.target.flat()])
  const shift: Pose = { pos: vec(-1 - box.max.x, -(box.min.y + box.max.y) / 2), rot: 0 }
  const moveCurves = (cs: Curve[]) => cs.map((c) => transform(c, shift))
  let x = 1
  const boards = s.boards.map((b): Board => {
    const bb = bounds(transformRegion(b.region, { pos: vec(0, 0), rot: b.pose.rot }).flat())
    const pos = vec(x - bb.min.x, -(bb.min.y + bb.max.y) / 2)
    x += bb.max.x - bb.min.x + 0.7
    return { ...b, pose: { pos, rot: b.pose.rot } }
  })
  return {
    ...s,
    outline: moveCurves(s.outline),
    obstacles: s.obstacles.map(moveCurves),
    joint: moveCurves(s.joint),
    edges: moveCurves(s.edges),
    vertices: s.vertices.map((v) => vec(v.x + shift.pos.x, v.y + shift.pos.y)),
    target: transformRegion(s.target, shift),
    zones: s.zones.map((z) => ({ ...z, region: transformRegion(z.region, shift) })),
    walls: transformRegion(s.walls, shift),
    solids: transformRegion(s.solids, shift),
    boards,
  }
}

function makeBoard(rng: Rng, zone: Zone, sceneRot: number, tilt: number): Board {
  const upright = transformRegion(zone.region, { pos: vec(0, 0), rot: -sceneRot })
  const box = bounds(upright.flat())
  const [hw, hh] = [(box.max.x - box.min.x + rng.range(0.8, 2)) / 2, (box.max.y - box.min.y + rng.range(0.8, 2)) / 2]
  return {
    region: makeRegion([vec(-hw, -hh), vec(hw, -hh), vec(hw, hh), vec(-hw, hh)]),
    pose: { pos: vec(0, 0), rot: tilt ? rng.range(-tilt, tilt) : 0 },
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
