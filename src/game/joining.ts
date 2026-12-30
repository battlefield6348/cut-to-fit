import { flattenLoop } from '../geometry/primitives'
import { area, difference, intersection, makeRegion, offset, transformRegion, union, type Region } from '../geometry/region'
import { add, scale } from '../geometry/vec'
import type { Level } from '../level/types'
import type { Doc, Piece } from '../tools/drawing'

/** 木頭可以敲緊的程度（公分）；相疊得比這更厚就卡住。與 S 級容許的偏差一致。 */
const SQUEEZE = 0.12
/** 尋找停止位置的步距與最遠距離。 */
const STEP = 0.05
const REACH = 16
/** 標示卡住處時，假想再往內推進的距離。 */
const PRESS = 0.12

export interface Joined {
  pieces: Piece[]
  /** 尚未到位就互相卡住，或被管線、牆擋住。 */
  jammed: boolean
  /** 彼此頂住的位置，供標示用。 */
  contact: Region
}

/** 去掉薄於 depth 的部分；剩下的才是真正撞上的地方。 */
const thicker = (r: Region, depth: number): Region => (r.length ? offset(offset(r, -depth / 2), depth / 2) : [])
const placed = (pieces: Piece[]): Region[] => pieces.map((p) => transformRegion(p.region, p.pose))

/**
 * 合併時各片的目標擺放。木條轉半圈外形相同，玩家可能從另一端下刀；
 * 也可能已自行擺好。接縫走法不限，因此兩片一起考慮，取合起來最接近放樣圖外形的組合。
 */
function aim(level: Level, doc: Doc): Piece[][] {
  const options = level.boards.map(({ home }, board) => {
    const mine = doc.pieces.filter((p) => p.board === board)
    return [...[home, { ...home, rot: home.rot + Math.PI }].map((pose) => mine.map((p) => ({ ...p, pose }))), mine]
      .map((pieces) => ({ pieces, region: placed(pieces).reduce<Region>((a, r) => union(a, r), []) }))
  })
  let best = { pieces: options.map((o) => o[0].pieces), error: Infinity }
  for (const a of options[0]) {
    for (const b of options[1]) {
      const all = union(a.region, b.region)
      const error = area(difference(level.target, all)) + area(difference(all, level.target)) + area(intersection(a.region, b.region))
      if (error < best.error - 1e-3) best = { pieces: [a.pieces, b.pieces], error }
    }
  }
  return best.pieces
}

/** 兩片沿滑入方向靠攏：能密合就到位，否則停在互相碰到的地方，不會穿過彼此、管線或牆。 */
export function joinPieces(level: Level, doc: Doc): Joined {
  const goal = aim(level, doc)
  const fixed = [...level.walls, ...(level.pipe ? [makeRegion(flattenLoop([level.pipe]))] : [])]
  /** 第 i 片退後 d 時的擺放。 */
  const back = (i: number, d: number) => goal[i].map((p) => ({ ...p, pose: { ...p.pose, pos: add(p.pose.pos, scale(level.boards[i].entry, d)) } }))
  const clash = (a: Region[], b: Region[], depth: number) => a.flatMap((x) => b.flatMap((y) => thicker(intersection(x, y), depth)))

  // 被管線或牆擋住的那一片先停下，另一片仍可繼續靠近
  const stops = goal.map((_, i) => nearestClear((d) => clash(placed(back(i, d)), fixed, SQUEEZE).length === 0))
  const at = (d: number) => goal.map((_, i) => back(i, Math.max(stops[i], d)))
  const clear = (d: number) => {
    const [a, b] = at(d).map(placed)
    return clash(a, b, SQUEEZE).length === 0
  }
  const gap = nearestClear(clear)
  const jammed = gap > 0 || stops.some((s) => s > 0)
  const pieces = at(gap).flat()
  if (!jammed) return { pieces, jammed, contact: [] }

  const pushed = goal.map((_, i) => placed(back(i, Math.max(stops[i], gap) - PRESS)))
  const contact = [
    ...(gap > 0 ? clash(pushed[0], pushed[1], 0.02) : []),
    ...pushed.flatMap((p, i) => (stops[i] > 0 && stops[i] >= gap ? clash(p, fixed, 0.02) : [])),
  ]
  return { pieces, jammed, contact }
}

/** 由密合處往外找第一個不相撞的距離，再以二分法逼近剛好碰到的位置。 */
function nearestClear(clear: (d: number) => boolean): number {
  if (clear(0)) return 0
  let free = STEP
  while (free < REACH && !clear(free)) free += STEP
  let blocked = free - STEP
  for (let i = 0; i < 8; i++) {
    const mid = (free + blocked) / 2
    if (clear(mid)) free = mid
    else blocked = mid
  }
  return free
}
