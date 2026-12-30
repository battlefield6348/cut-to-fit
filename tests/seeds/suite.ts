import { expect, it } from 'vitest'
import { evaluate } from '../../src/game/scoring'
import { generateLevel } from '../../src/level/generator'
import { DIFFICULTIES, type Difficulty, type LevelType } from '../../src/level/types'
import { validateLevel } from '../../src/level/validator'

const SEEDS_PER_TYPE = 1000

/** 每種類型各自一個測試檔，讓 Vitest 平行執行。 */
export function seedSuite(type: LevelType) {
  const difficulties = ([1, 2, 3, 4, 5] as Difficulty[]).filter((d) => DIFFICULTIES[d].types.includes(type))
  it(`類型 ${type}：${SEEDS_PER_TYPE} 組種子皆合法、材料足夠且理想答案滿分`, () => {
    for (let i = 0; i < SEEDS_PER_TYPE; i++) {
      const level = generateLevel({ difficulty: difficulties[i % difficulties.length], seed: i.toString(16), type })
      const errors = validateLevel(level)
      if (errors.length) throw new Error(`${level.code}: ${errors}`)
      const ideal = evaluate(level, level.zones)
      expect(ideal.grade).toBe('S')
      expect(ideal.fit).toBeGreaterThan(99.99)
      expect(ideal.collisionArea).toBeLessThan(1e-3)
    }
  })
}
