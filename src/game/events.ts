import type { Region } from '../geometry/region'
import type { Pose } from '../geometry/vec'
import type { Grade } from './scoring'

/** 不屬於遊戲狀態的一次性事件，供動畫與音效使用。 */
export type GameEvent =
  | { type: 'cut'; offcuts: { region: Region; board: number }[] }
  | { type: 'submitted'; grade: Grade }
  /** 兩片開始合併；from 為各材料合併前的擺放。 */
  | { type: 'merging'; from: Map<number, Pose>; jammed: boolean }
  /** 還沒到位就撞在一起。 */
  | { type: 'bumped' }
  | { type: 'joined' }
  | { type: 'drawn' }
  | { type: 'snapped' }

type Listener = (e: GameEvent) => void
const listeners = new Set<Listener>()

export const emit = (e: GameEvent) => listeners.forEach((l) => l(e))

export function onGameEvent(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}
