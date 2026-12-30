import type { Difficulty } from '../level/types'
import type { Grade } from './scoring'

export interface Settings { snap: boolean; sound: boolean }

export interface Best { fit: number; grade: Grade; seconds: number; draws: number; cuts: number; waste: number }

export interface Saved {
  settings: Settings
  /** 以關卡種子碼為鍵的最佳紀錄。 */
  best: Record<string, Best>
  lastCode: string | null
  difficulty: Difficulty
  endlessBest: number
  seenHelp: boolean
}

const KEY = 'craftometry'
const MAX_RECORDS = 200
const DEFAULTS: Saved = { settings: { snap: true, sound: true }, best: {}, lastCode: null, difficulty: 1, endlessBest: 0, seenHelp: false }

export function loadSaved(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>
    return { ...DEFAULTS, ...raw, settings: { ...DEFAULTS.settings, ...raw.settings } }
  } catch {
    return DEFAULTS // 無法使用或內容損毀時以預設值繼續遊戲
  }
}

export function persist(saved: Saved) {
  const best = Object.fromEntries(Object.entries(saved.best).slice(-MAX_RECORDS))
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...saved, best }))
  } catch {
    // 隱私模式或容量不足：紀錄不保存，但不影響遊玩
  }
}
