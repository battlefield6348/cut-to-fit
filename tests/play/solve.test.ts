import { describe, expect, it } from 'vitest'
import { startLevel } from '../../src/game/store'
import type { Difficulty } from '../../src/level/types'
import { game, solve } from './artisan'

/** 每種難度取多組種子，全程只用三種工具的指標操作完成。 */
const SEEDS = Array.from({ length: 40 }, (_, i) => `PLAY${i}`)

describe('以直尺、圓規、鉛筆實際操作解題', () => {
  it.each(([1, 2, 3, 4, 5] as Difficulty[]).flatMap((d) => [[d, 'drag'], [d, 'merge']] as const))('難度 %i 以 %s 就位可以取得 S', (difficulty, by) => {
    const failures: string[] = []
    const types = new Set<string>()
    for (const seed of SEEDS) {
      startLevel(difficulty, seed)
      types.add(game().level.type)
      try {
        const r = solve(by)
        if (r.grade !== 'S') failures.push(`${game().level.code}(${game().level.type}) ${r.grade} ${r.fit.toFixed(2)} 縫隙${r.gapWidth.toFixed(3)} 超出${r.excessWidth.toFixed(3)}`)
      } catch (e) {
        failures.push(`${game().level.code}(${game().level.type}) ${(e as Error).message.split('\n')[0]}`)
      }
    }
    expect(failures).toEqual([])
    expect(types.size).toBeGreaterThanOrEqual(difficulty === 1 || difficulty === 5 ? 1 : 2)
  })
})
