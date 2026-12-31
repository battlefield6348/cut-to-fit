import { describe, expect, it } from 'vitest'
import { tangentAt } from '../src/geometry/primitives'
import { area, components, corners } from '../src/geometry/region'
import { cross } from '../src/geometry/vec'
import { generateLevel, parseCode } from '../src/level/generator'
import type { Difficulty } from '../src/level/types'
import { validateLevel } from '../src/level/validator'

describe('隨機關卡', () => {
  it('不合格的候選場景會重新生成，直到通過驗證', () => {
    const levels = Array.from({ length: 30 }, (_, i) => generateLevel({ difficulty: 5, seed: `R${i}` }))
    expect(levels.some((l) => l.rejected > 0)).toBe(true)
    expect(levels.flatMap(validateLevel)).toEqual([])
  })

  it('同一種子完全重現，不同種子不同', () => {
    for (const d of [1, 2, 3, 4, 5] as Difficulty[]) {
      const a = generateLevel({ difficulty: d, seed: '7F3A9C' })
      expect(generateLevel({ difficulty: d, seed: '7F3A9C' })).toEqual(a)
      expect(generateLevel({ difficulty: d, seed: '7F3A9D' })).not.toEqual(a)
    }
  })

  it('角度連續分布，不限於常見角度', () => {
    const angles = new Set<number>()
    for (let i = 0; i < 100; i++) {
      const { outline } = generateLevel({ difficulty: 1, seed: `ang${i}` })
      for (const c of outline) if (c.t === 'line') angles.add(Math.round((Math.atan2(c.b.y - c.a.y, c.b.x - c.a.x) * 1800) / Math.PI))
    }
    expect(angles.size).toBeGreaterThan(80)
  })

  it('不合格的場景會被驗證器拒絕', () => {
    const level = generateLevel({ difficulty: 1, seed: 'X' })
    const small = level.boards.map((b) => ({ ...b, region: b.region.map((p) => p.map((v) => ({ x: v.x * 0.5, y: v.y * 0.5 }))) }))
    expect(validateLevel({ ...level, boards: small })).toContain('材料不足以覆蓋安裝區域')
    const [a, b, ...rest] = level.outline
    expect(validateLevel({ ...level, outline: [b, a, ...rest] })).not.toEqual([])
    expect(corners(level.target)).toHaveLength(4)
  })

  it('階梯牆面只需一片材料，且階梯凸角皆為直角', () => {
    for (const difficulty of [2, 3, 4] as Difficulty[]) {
      const { boards, outline } = generateLevel({ difficulty, seed: 'STEP', type: 'I' })
      expect(boards).toHaveLength(1)
      const turns = outline.map((c, i) => {
        const [u, v] = [tangentAt(c, 1), tangentAt(outline[(i + 1) % outline.length], 0)]
        return Math.atan2(cross(u, v), u.x * v.x + u.y * v.y)
      })
      const convex = turns.filter((t) => t < 0)
      expect(convex.length).toBeGreaterThanOrEqual(difficulty + 1)
      for (const t of convex) expect(t).toBeCloseTo(-Math.PI / 2)
    }
  })

  it('開放邊切齊後不留下懸空碎牆', () => {
    for (const difficulty of [2, 3, 4] as Difficulty[]) {
      for (let i = 0; i < 50; i++) {
        const level = generateLevel({ difficulty, seed: `STEP${i}`, type: 'I' })
        expect(components(level.walls).filter((c) => area(c) > 0.001), level.code).toHaveLength(1)
      }
    }
  })

  it('種子碼解析', () => {
    expect(parseCode(' 3-7f3a9c ', 1)).toEqual({ difficulty: 3, seed: '7F3A9C' })
    expect(parseCode('#ABC', 2)).toEqual({ difficulty: 2, seed: 'ABC' })
    expect(parseCode('9-ABC', 2)).toBeNull()
    expect(parseCode('<script>', 2)).toBeNull()
  })
})
