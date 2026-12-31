import type { Curve } from '../geometry/primitives'
import type { Region } from '../geometry/region'
import type { Pose, Vec } from '../geometry/vec'

export type LevelType = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I'
export type Difficulty = 1 | 2 | 3 | 4 | 5

export const LEVEL_NAMES: Record<LevelType, string> = {
  A: '斜角裁切', B: '雙牆轉角', C: '凸出障礙', D: '圓柱避讓',
  E: '不規則牆面', F: '曲線牆面', G: '雙材料接合', H: '複合障礙', I: '階梯牆面',
}

export const DIFFICULTIES: Record<Difficulty, { name: string; zh: string; hint: string; types: LevelType[] }> = {
  1: { name: 'APPRENTICE', zh: '學徒', hint: '單一斜面，簡單直線裁切', types: ['A'] },
  2: { name: 'CRAFTSMAN', zh: '工匠', hint: '不規則轉角、障礙與多段直線', types: ['B', 'C', 'E', 'I'] },
  3: { name: 'SPECIALIST', zh: '專家', hint: '圓柱、圓弧與雙材料接合', types: ['C', 'D', 'F', 'G', 'I'] },
  4: { name: 'EXPERT', zh: '大師傅', hint: '多重凹凸角，圓弧與直線組合', types: ['D', 'E', 'F', 'G', 'H', 'I'] },
  5: { name: 'MASTER', zh: '宗師', hint: '複合異形空間，多階段作圖與裁切', types: ['H'] },
}

/** 某塊材料應填滿的區域。僅供引擎內部評分，不直接顯示為答案。 */
export interface Zone { region: Region; board: number }

export interface Board { region: Region; pose: Pose }

export interface Level {
  code: string
  difficulty: Difficulty
  type: LevelType
  /** 通過驗證前捨棄的候選場景數。 */
  rejected: number
  outline: Curve[]
  obstacles: Curve[][]
  joint: Curve[]
  /** 所有肉眼可見的場景輪廓：外框、障礙物、接合界線。 */
  edges: Curve[]
  vertices: Vec[]
  target: Region
  zones: Zone[]
  walls: Region
  solids: Region
  boards: Board[]
}
