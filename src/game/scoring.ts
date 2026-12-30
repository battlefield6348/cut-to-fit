import { area, difference, intersection, offset, union, type Region } from '../geometry/region'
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
  /** 縫隙最寬處，以及超出放樣圖外形最多處的寬度（公分）。 */
  gapWidth: number
  excessWidth: number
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

/** 窄於 0.1 mm 的細縫肉眼看不見，且近乎退化的多邊形會被繪圖引擎填成大片色塊。 */
const HAIRLINE = 0.01
const opened = (r: Region, width: number): Region => offset(offset(r, -width / 2), width / 2)

/** 只看合起來的外形與縫隙；兩片之間的接縫走在哪裡、是什麼形狀都不影響評分。 */
export function evaluate(level: Level, pieces: Placed[]): Score {
  const placed = pieces.filter((p) => area(intersection(p.region, level.target)) > 0.05)
  const all = placed.reduce<Region>((acc, p) => union(acc, p.region), [])
  const overlapArea = Math.max(0, placed.reduce((s, p) => s + area(p.region), 0) - area(all))
  const installed = level.boards.every((_, i) => placed.some((p) => p.board === i))

  const gap = difference(level.target, all)
  const excess = difference(all, level.target)
  const matched = area(level.target) - area(gap)
  const [gapWidth, excessWidth] = [thickness(gap), thickness(excess)]
  const fit = (matched / (area(level.target) + area(excess) + overlapArea)) * 100
  const boardArea = level.boards.reduce((s, b) => s + area(b.region), 0)
  const passed = GRADES.find((g) => fit >= g.fit && Math.max(gapWidth, excessWidth) <= g.deviation && overlapArea <= g.overlap)
  return {
    fit,
    grade: installed && passed ? passed.grade : 'D',
    installed,
    gap: opened(gap, HAIRLINE),
    gapArea: area(gap),
    excessArea: area(excess),
    gapWidth,
    excessWidth,
    overlapArea,
    waste: (1 - matched / boardArea) * 100,
  }
}

/** 區域最寬處的寬度（能放進去的最大圓的直徑）。 */
function thickness(r: Region): number {
  const fits = (w: number) => offset(r, -w / 2).length > 0
  if (!r.length || !fits(HAIRLINE)) return 0
  let [low, high] = [HAIRLINE, HAIRLINE * 2]
  while (high < 20 && fits(high)) [low, high] = [high, high * 2]
  for (let i = 0; i < 10; i++) {
    const mid = (low + high) / 2
    if (fits(mid)) low = mid
    else high = mid
  }
  return low
}
