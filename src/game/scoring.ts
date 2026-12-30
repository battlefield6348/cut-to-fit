import { curvesOf, flatten, type Line } from '../geometry/primitives'
import {
  area, boundaryDistance, contains, difference, edges, intersection, offset, sampleLines, union, type Region,
} from '../geometry/region'
import type { Vec } from '../geometry/vec'
import type { Level } from '../level/types'

export type Grade = 'S' | 'A' | 'B' | 'C' | 'D'

export interface Placed { board: number; region: Region }

export interface Score {
  fit: number
  grade: Grade
  /** 左右兩片都已放上放樣圖。 */
  installed: boolean
  /** 供標示用：放樣圖上沒有木頭的空隙，已去除捨入誤差造成的細縫。 */
  gap: Region
  gapArea: number
  excessArea: number
  /** 理想邊界與實際邊界的最大偏差（公分）。 */
  maxDeviation: number
  /** 兩片之間的最大接縫寬度；尚未裝齊時為 null。 */
  seam: number | null
  /** 材料彼此重疊的面積。 */
  overlapArea: number
  waste: number
}

/** 各評級同時要求契合度與局部偏差，避免大面積掩蓋局部錯誤。 */
const GRADES: { grade: Grade; fit: number; deviation: number; overlap: number }[] = [
  { grade: 'S', fit: 99.5, deviation: 0.12, overlap: 0.3 },
  { grade: 'A', fit: 98, deviation: 0.3, overlap: 0.6 },
  { grade: 'B', fit: 95, deviation: 0.7, overlap: 1.6 },
  { grade: 'C', fit: 90, deviation: 1.4, overlap: 4 },
]

const SAMPLE_STEP = 0.15

/** 窄於 0.1 mm 的細縫肉眼看不見，且近乎退化的多邊形會被繪圖引擎填成大片色塊。 */
const HAIRLINE = 0.01
const visible = (r: Region) => offset(offset(r, -HAIRLINE / 2), HAIRLINE / 2)

export function evaluate(level: Level, pieces: Placed[]): Score {
  const placed = pieces.filter((p) => area(intersection(p.region, level.target)) > 0.05)
  const all = placed.reduce<Region>((acc, p) => union(acc, p.region), [])
  const overlapArea = Math.max(0, placed.reduce((s, p) => s + area(p.region), 0) - area(all))

  let matched = 0
  let maxDeviation = 0
  let installed = true
  const byZone = level.zones.map((zone) => {
    const mine = placed.filter((p) => p.board === zone.board).reduce<Region>((acc, p) => union(acc, p.region), [])
    const inside = area(intersection(zone.region, mine))
    if (inside < 0.05) installed = false
    matched += inside
    if (mine.length) maxDeviation = Math.max(maxDeviation, hausdorff(zone.region, mine))
    return mine
  })

  const gap = difference(level.target, all)
  const fit = (matched / (area(union(level.target, all)) + overlapArea)) * 100
  const boardArea = level.boards.reduce((s, b) => s + area(b.region), 0)
  const passed = GRADES.find((g) => fit >= g.fit && maxDeviation <= g.deviation && overlapArea <= g.overlap)
  return {
    fit,
    grade: installed && passed ? passed.grade : 'D',
    installed,
    gap: visible(gap),
    gapArea: area(gap),
    excessArea: area(difference(all, level.target)),
    maxDeviation,
    seam: installed ? seamWidth(level, byZone) : null,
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
