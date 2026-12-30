import { intersect } from '../geometry/intersections'
import { angleBetween, curveLength, flattenLoop, pointAt, tangentAt, type Curve } from '../geometry/primitives'
import { area, bounds, components, difference, intersection, offset, transformRegion, type Region } from '../geometry/region'
import { dist, scale, vec } from '../geometry/vec'
import { evaluate } from '../game/scoring'
import { COMPASS_MAX } from '../tools/compass'
import type { Level } from './types'

const MIN_EDGE = 0.8
const MIN_ANGLE = 0.44 // 約 25°
const MIN_THICKNESS = 0.8
const CLEARANCE = 0.8

/** 回傳所有不合格原因；空陣列表示可交付玩家。 */
export function validateLevel(level: Level): string[] {
  const cheap = [...checkCurves(level), ...checkLoop(level.outline)]
  if (cheap.length) return cheap
  const shape = [...checkObstacles(level), ...level.zones.flatMap((z) => checkZone(z.region))]
  if (shape.length) return shape
  return [...checkBoards(level), ...checkIdealFit(level)]
}

function checkCurves(level: Level): string[] {
  const errors: string[] = []
  for (const c of level.edges) {
    if (curveLength(c) < MIN_EDGE) errors.push('線段過短，無法操作')
    if (c.t === 'arc') {
      if (c.r > COMPASS_MAX) errors.push('圓弧半徑超出圓規開口')
      // 需要在弧上取得足夠分散的三點，才能以中垂線求圓心
      if (Math.abs(c.sweep) < 0.6) errors.push('圓弧過平，圓心無法可靠求得')
    }
  }
  return errors
}

function checkLoop(loop: Curve[]): string[] {
  for (let i = 0; i < loop.length; i++) {
    const next = loop[(i + 1) % loop.length]
    if (dist(pointAt(loop[i], 1), pointAt(next, 0)) > 1e-6) return ['外框未封閉']
    const interior = angleBetween(scale(tangentAt(loop[i], 1), -1), tangentAt(next, 0))
    if (interior < MIN_ANGLE) return ['夾角過小']
    const turn = angleBetween(tangentAt(loop[i], 1), tangentAt(next, 0))
    // 接合線端點位於直邊中間，turn 為 0 屬正常
    if (turn > 1e-6 && turn < 0.21) return ['轉折過淺，肉眼難以辨識']
    for (let j = i + 1; j < loop.length; j++) {
      const shared = [pointAt(loop[i], 0), pointAt(loop[i], 1)]
      if (intersect(loop[i], loop[j]).some((h) => shared.every((s) => dist(s, h.p) > 1e-5))) return ['外框自相交']
    }
  }
  if (area([flattenLoop(loop)]) < 20) return ['面積過小']
  return []
}

function checkObstacles({ obstacles, outline, joint }: Level): string[] {
  const pipes = obstacles.map((o) => o[0]).filter((c) => c.t === 'arc')
  const others = [...outline, ...joint]
  for (const [i, p] of pipes.entries()) {
    const ring = [flattenLoop([{ ...p, r: p.r + CLEARANCE }])]
    if (Math.abs(area(intersection(ring, [flattenLoop(outline)])) - area(ring)) > 1e-3) return ['圓柱過於靠近或超出邊界']
    const grown: Curve = { ...p, r: p.r + CLEARANCE }
    if (others.some((o) => intersect(grown, o).length > 0)) return ['圓柱與邊界重疊']
    if (pipes.slice(i + 1).some((q) => dist(p.c, q.c) < p.r + q.r + CLEARANCE)) return ['圓柱彼此過近']
  }
  return []
}

function checkZone(region: Region): string[] {
  if (area(region) < 12) return ['安裝區域過小']
  if (components(region).length !== 1) return ['安裝區域不連通']
  const core = offset(region, -MIN_THICKNESS / 2)
  if (components(core).length !== 1) return ['安裝區域有過窄的頸部']
  const opened = offset(core, MIN_THICKNESS / 2)
  if (area(difference(region, opened)) > 0.15) return ['安裝區域有過窄的碎片']
  return []
}

/** 材料存在一個能完整覆蓋理想輪廓的擺放方式。 */
function checkBoards(level: Level): string[] {
  for (const z of level.zones) {
    const board = level.boards[z.board]
    const covered = candidateRotations(level).some((rot) => {
      const turned = transformRegion(z.region, { pos: vec(0, 0), rot: -rot })
      const [need, have] = [bounds(turned.flat()), bounds(board.region.flat())]
      return need.max.x - need.min.x < have.max.x - have.min.x && need.max.y - need.min.y < have.max.y - have.min.y
    })
    if (!covered) return ['材料不足以覆蓋安裝區域']
  }
  return []
}

/** 材料邊與任一場景直線平行的方向，玩家可用貼齊操作達成。 */
const candidateRotations = (level: Level) => [
  0,
  ...level.outline.flatMap((c) => (c.t === 'line' ? [0, 1, 2, 3].map((k) => Math.atan2(c.b.y - c.a.y, c.b.x - c.a.x) + (k * Math.PI) / 2) : [])),
]

function checkIdealFit(level: Level): string[] {
  const result = evaluate(level, level.zones.map((z) => ({ board: z.board, region: z.region })))
  return result.grade === 'S' && result.fit > 99.99 ? [] : ['理想答案無法取得滿分']
}
