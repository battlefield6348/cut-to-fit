import type { Arc, Curve } from '../geometry/primitives'
import type { Region } from '../geometry/region'
import type { Pose, Vec } from '../geometry/vec'

export type LevelType = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L'
/** outer：外牆角，木條包住凸出的牆；inner：內牆角，木條靠在凹進的牆裡。 */
export type Corner = 'outer' | 'inner'
export type Difficulty = 1 | 2 | 3 | 4 | 5

export const LEVEL_NAMES: Record<LevelType, string> = {
  A: '方榫', B: '斜榫', C: '三角榫', D: '鳩尾榫',
  E: '梯形榫', F: '圓弧榫', G: '雙榫', H: '複合榫',
  I: '牆角斜接', J: '牆角榫接', K: '牆角管線', L: '牆角大小板',
}

/** 畫面顯示的關卡名稱；牆角關卡區分內外。 */
export const levelName = ({ type, corner }: Pick<Level, 'type' | 'corner'>) =>
  corner ? LEVEL_NAMES[type].replace('牆角', corner === 'outer' ? '外牆角' : '內牆角') : LEVEL_NAMES[type]

export const DIFFICULTIES: Record<Difficulty, { name: string; zh: string; hint: string; types: LevelType[] }> = {
  1: { name: 'APPRENTICE', zh: '學徒', hint: '牆角斜接，或斜口加一個方榫', types: ['A', 'I'] },
  2: { name: 'CRAFTSMAN', zh: '工匠', hint: '斜榫、三角榫、梯形榫，或有管線、大小板的牆角', types: ['B', 'C', 'E', 'I', 'K', 'L'] },
  3: { name: 'SPECIALIST', zh: '專家', hint: '鳩尾榫與圓弧榫，木條需自行轉正', types: ['D', 'E', 'F', 'J', 'K', 'L'] },
  4: { name: 'EXPERT', zh: '大師傅', hint: '鳩尾、圓弧，或一次兩個榫頭', types: ['D', 'F', 'G', 'J', 'K', 'L'] },
  5: { name: 'MASTER', zh: '宗師', hint: '圓弧與異形榫頭並用的複合接合', types: ['H'] },
}

/** 參考切法中，某片木條裁切後的形狀。供生成與驗證使用，不作為評分依據。 */
export interface Zone {
  region: Region
  board: number
  /** 這片木條接合端的完整切線；有管線時包含繞過管線的半圓。 */
  cut: Curve[]
}

/** 未裁切的木條；局部 x 軸沿木條長邊。 */
export interface Board {
  region: Region
  /** 初始擺放。 */
  pose: Pose
  /** 合併時的擺放：遠端與長邊對齊放樣圖。裁切不改變局部座標，切完仍適用。 */
  home: Pose
  /** 合併時由哪個方向滑入（單位向量）；牆角關卡為沿牆遠離牆角的方向。 */
  entry: Vec
}

export interface Level {
  code: string
  difficulty: Difficulty
  type: LevelType
  /** 通過驗證前捨棄的候選場景數。 */
  rejected: number
  /** 兩片合併後的外框。 */
  outline: Curve[]
  /** 參考切法的接縫；有管線時於管線處中斷。 */
  joint: Curve[]
  /** 從接縫中間穿過的管線（整圓）。 */
  pipe?: Arc
  /** 放樣圖上所有可見的線：外框、接合線與管線輪廓。 */
  edges: Curve[]
  vertices: Vec[]
  target: Region
  /** 依序為左片、右片。 */
  zones: Zone[]
  boards: Board[]
  /** 僅牆角關卡才有。 */
  corner?: Corner
  /** 牆角關卡中，木條所靠的左右兩面牆；純粹作為場景，不參與評分。 */
  walls: Region[]
}
