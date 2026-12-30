import { curvesOf, flatten, type Line } from '../geometry/primitives'
import {
  area, boundaryDistance, contains, difference, edges, intersection, sampleLines, union, type Region,
} from '../geometry/region'
import type { Vec } from '../geometry/vec'
import type { Level } from '../level/types'

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D'

export interface Placed { board: number; region: Region }

export interface Score {
  fit: number
  grade: Grade
  /** 每個安裝區都有對應的材料。 */
  installed: boolean
  gap: Region
  excess: Region
  gapArea: number
  excessArea: number
  /** 理想邊界與實際邊界的最大偏差（公分）。 */
  maxDeviation: number
  /** 雙材料關卡的最大接縫寬度；單材料為 null。 */
  seam: number | null
  /** 與牆體或障礙物重疊的面積。 */
  collisionArea: number
  /** 材料彼此重疊的面積。 */
  overlapArea: number
  waste: number
}

/** 各評級同時要求契合度與局部偏差，避免大面積掩蓋局部錯誤。 */
const GRADES: { grade: Grade; fit: number; deviation: number; collision: number }[] = [
  { grade: 'S', fit: 99.5, deviation: 0.12, collision: 0.3 },
  { grade: 'A', fit: 98, deviation: 0.3, collision: 0.6 },
  { grade: 'B', fit: 95, deviation: 0.7, collision: 1.6 },
  { grade: 'C', fit: 90, deviation: 1.4, collision: 4 },
]

const SAMPLE_STEP = 0.15

export function evaluate(level: Level, pieces: Placed[]): Score {
  const placed = pieces.filter((p) => area(intersection(p.region, level.target)) > 0.05)
  const all = placed.reduce<Region>((acc, p) => union(acc, p.region), [])
  const overlapArea = Math.max(0, placed.reduce((s, p) => s + area(p.region), 0) - area(all))

  let matched = 0
  let gap: Region = []
  let excess: Region = []
  let maxDeviation = 0
  let installed = true
  const byZone = level.zones.map((zone) => {
    const mine = placed.filter((p) => p.board === zone.board).reduce<Region>((acc, p) => union(acc, p.region), [])
    const inside = area(intersection(zone.region, mine))
    if (inside < 0.05) installed = false
    matched += inside
    gap = union(gap, difference(zone.region, mine))
    excess = union(excess, difference(mine, zone.region))
    if (mine.length) maxDeviation = Math.max(maxDeviation, hausdorff(zone.region, mine))
    return mine
  })

  const fit = (matched / (area(union(level.target, all)) + overlapArea)) * 100
  const collisionArea = area(intersection(all, level.solids))
  const boardArea = level.boards.reduce((s, b) => s + area(b.region), 0)
  const passed = GRADES.find((g) => fit >= g.fit && maxDeviation <= g.deviation && collisionArea + overlapArea <= g.collision)
  return {
    fit,
    grade: installed && passed ? passed.grade : 'D',
    installed,
    gap,
    excess,
    gapArea: area(gap),
    excessArea: area(excess),
    maxDeviation,
    seam: level.joint.length && installed ? seamWidth(level, byZone) : null,
    collisionArea,
    overlapArea,
    waste: (1 - matched / boardArea) * 100,
  }
}

function hausdorff(a: Region, b: Region): number {
  const oneWay = (from: Region, to: Region) => {
    const target = edges(to)
    return sampleLines(edges(from), SAMPLE_STEP).reduce((m, p) => Math.max(m, boundaryDistance(target, p)), 0)
  }
  return Math.max(oneWay(a, b), oneWay(b, a))
}

/** 沿接合線取樣，累加到兩側材料的距離即為該處縫寬。 */
function seamWidth(level: Level, sides: Region[]): number {
  const boundaries = sides.map(edges)
  const joint = level.joint.flatMap((c) => curvesOf({ t: 'path', pts: flatten(c) }) as Line[])
  const widthAt = (p: Vec) => sides.reduce((s, r, i) => s + (contains(r, p) ? 0 : boundaryDistance(boundaries[i], p)), 0)
  return sampleLines(joint, SAMPLE_STEP).reduce((m, p) => Math.max(m, widthAt(p)), 0)
}
