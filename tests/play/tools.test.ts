import { beforeEach, describe, expect, it } from 'vitest'
import { flattenLoop, type Arc } from '../../src/geometry/primitives'
import { area, edges, intersection, makeRegion, offset, union } from '../../src/geometry/region'
import { add, cross, dist, lerp, norm, sub, toWorld, vec, type Vec } from '../../src/geometry/vec'
import { pointerDown, pointerMove, pointerUp } from '../../src/game/controller'
import { beginCut, clearDrawing, confirmCut, finishMerge, redo, resetLevel, resetView, resumeWork, selectTool, setCompassMode, setPencilMode, setViewport, startFromCode, startLevel, submit, toggleFace, undo, updateSettings } from '../../src/game/store'
import { evaluate } from '../../src/game/scoring'
import { compassTip } from '../../src/tools/compass'
import { edgePoint } from '../../src/tools/ruler'
import { alignRuler, click, dragTo, game, moveCompass, moveRulerTo, openCompass, ruleLine, solve, sweep, zoomIn } from './artisan'

const board = () => game().doc.pieces[0]
const onBoard = (x: number, y: number) => toWorld(board().pose, vec(x, y))

function expectMarkAt(p: Vec) {
  const { geom } = game().doc.bench.at(-1)!
  if (geom.t !== 'mark') throw new Error('應為定位點')
  expect(dist(geom.p, p)).toBeLessThan(1e-9)
}

beforeEach(() => {
  startLevel(1, 'TOOLS')
  updateSettings({ snap: true })
  zoomIn()
})

describe('直尺與鉛筆', () => {
  it('沿直尺畫出的線精確通過兩個轉角，平移後保持平行', () => {
    const [a, b] = game().level.vertices
    alignRuler(a, b)
    ruleLine(a, b, 'aux')
    const edge = game().doc.bench.at(-1)!.geom
    expect(edge).toMatchObject({ t: 'line' })
    const { rot } = game().ruler
    moveRulerTo(onBoard(-2, 0))
    expect(game().ruler.rot).toBe(rot)
    ruleLine(edgePoint(game().ruler, 1), edgePoint(game().ruler, 3), 'aux')
    expect(board().strokes).toHaveLength(1)
  })

  it('跨越材料邊緣的線會分別附著於材料與工作桌', () => {
    moveRulerTo(onBoard(-20, 1))
    alignRuler(onBoard(-9, 1), onBoard(3, 1))
    ruleLine(edgePoint(game().ruler, 0), edgePoint(game().ruler, 14), 'aux')
    expect(board().strokes).toHaveLength(1)
    expect(game().doc.bench.length).toBeGreaterThanOrEqual(1)
    const before = board().strokes[0].geom
    selectTool('hand')
    const grab = onBoard(0, 3)
    moveRulerTo(vec(0, 30))
    moveCompass(vec(0, 60))
    selectTool('hand')
    dragTo(grab, add(grab, vec(3, 5)))
    expect(board().strokes[0].geom).toEqual(before)
  })
})

describe('圓規', () => {
  it('移動時保持開口，可複製距離', () => {
    const [a, b] = game().level.vertices
    openCompass(a, b)
    expect(game().compass.r).toBeCloseTo(dist(a, b), 9)
    moveCompass(onBoard(0, 0))
    expect(game().compass.r).toBeCloseTo(dist(a, b), 9)
  })

  it('畫弧保留圓弧參數，掃滿一圈成為整圓', () => {
    openCompass(onBoard(0, 0), onBoard(1.2, 0))
    sweep(1.2)
    const arc = board().strokes.at(-1)!.geom as Arc
    expect(arc.t).toBe('arc')
    expect(arc.r).toBeCloseTo(1.2, 9)
    expect(Math.abs(arc.sweep)).toBeCloseTo(1.2, 6)
    sweep(7)
    expect(Math.abs((board().strokes.at(-1)!.geom as Arc).sweep)).toBeCloseTo(Math.PI * 2, 9)
  })

  it('輪廓轉印畫出平移後的同形輪廓', () => {
    const [a, b] = game().level.vertices
    openCompass(lerp(a, b, 0.2), add(lerp(a, b, 0.2), vec(-1, -3)))
    const offset = vec(compassTip(game().compass).x - game().compass.needle.x, compassTip(game().compass).y - game().compass.needle.y)
    setCompassMode('trace')
    const at = (t: number) => add(lerp(a, b, t), offset)
    dragTo(compassTip(game().compass), ...[0.25, 0.3, 0.35, 0.4, 0.45, 0.5].map(at))
    const last = game().doc.bench.at(-1)!.geom
    if (last.t !== 'line') throw new Error('應為直線')
    expect(Math.min(dist(last.a, at(0.2)), dist(last.b, at(0.2)))).toBeLessThan(1e-6)
    expect(Math.min(dist(last.a, at(0.5)), dist(last.b, at(0.5)))).toBeLessThan(1e-6)
  })
})

describe('裁切', () => {
  const cutAcross = () => {
    alignRuler(onBoard(-9, 1), onBoard(3, 1))
    ruleLine(onBoard(-9, 1), edgePoint(game().ruler, 14.9), 'cut')
  }

  it('確實改變材料面積，保留區域可選', () => {
    cutAcross()
    const total = area(board().region)
    beginCut()
    expect(game().faces).toHaveLength(2)
    expect(game().faces!.reduce((s, f) => s + area(f.region), 0)).toBeCloseTo(total, 3)
    confirmCut()
    expect(game().faces, '未選擇保留區域時不可裁切').toHaveLength(2)
    toggleFace(onBoard(0, -0.5))
    const kept = area(game().faces!.find((f) => f.keep)!.region)
    confirmCut()
    expect(game().doc.pieces, '另一片不受影響').toHaveLength(2)
    expect(area(game().doc.pieces.find((p) => p.board === 0)!.region)).toBeCloseTo(kept, 9)
    expect(kept).toBeLessThan(total)
  })

  it('未分割材料的裁切線不會改動材料', () => {
    ruleLine(onBoard(0, 0), onBoard(0.5, 0.5), 'cut')
    beginCut()
    expect(game().faces).toBeNull()
    expect(game().toast).not.toBeNull()
  })

  it('指定裁切只選取相鄰交點之間的線段，再點一次取消', () => {
    openCompass(onBoard(0, 0), onBoard(1.2, 0))
    sweep(7)
    alignRuler(onBoard(-3, 0), onBoard(3, 0))
    ruleLine(onBoard(-3, 0), onBoard(3, 0), 'aux')
    selectTool('pencil')
    setPencilMode('assign')
    click(onBoard(0, 1.2))
    const cut = board().strokes.at(-1)!
    expect(cut.kind).toBe('cut')
    expect(Math.abs((cut.geom as Arc).sweep)).toBeCloseTo(Math.PI, 6)
    click(onBoard(0, 1.2))
    expect(board().strokes.some((s) => s.kind === 'cut')).toBe(false)
  })
})

describe('提交與合併', () => {
  it('尚未切完不能提交', () => {
    submit()
    expect(game()).toMatchObject({ merging: false, outcome: null })
    expect(game().toast!.text).toContain('裁切')
  })

  it('提交後先合併才評分；期間鎖定操作，繼續修改回到提交前', () => {
    solve('merge')
    expect(game().outcome!.grade).toBe('S')
    resumeWork()
    const before = game().doc
    submit()
    expect(game()).toMatchObject({ merging: true, outcome: null })
    undo()
    expect(game().merging).toBe(true)
    finishMerge()
    expect(game().outcome).not.toBeNull()
    resumeWork()
    expect(game().doc).toBe(before)
    submit()
    resetLevel()
    finishMerge()
    expect(game().outcome, '重置後不應再評分').toBeNull()
  })

  it.each(['outer', 'inner'] as const)('牆角關卡的兩片沿各自的牆面滑入：%s', (corner) => {
    for (let i = 0; game().level.type !== 'I' || game().level.corner !== corner; i++) startLevel(1, `wall${i}`)
    const { boards, walls, target } = game().level
    // 牆面緊貼木條，但不與木條重疊
    for (const w of walls) {
      expect(area(intersection(w, target))).toBeLessThan(1e-3)
      expect(area(intersection(offset(w, 0.01), target))).toBeGreaterThan(0.03)
    }
    boards.forEach(({ entry }, i) => {
      const along = edges(walls[i]).some(({ a, b }) => Math.abs(cross(entry, norm(sub(b, a)))) < 1e-4)
      expect(along).toBe(true)
      expect(Math.sign(entry.x)).toBe(i ? 1 : -1)
    })
  })
})

describe('牆角管線', () => {
  it('兩片合起來剛好包住管線，只切成斜口則無法取得 S', () => {
    for (let i = 0; game().level.type !== 'K'; i++) startLevel(2, `pipe${i}`)
    const { level } = game()
    const hole = makeRegion(flattenLoop([level.pipe!]))
    expect(area(intersection(hole, level.target))).toBeLessThan(0.01)
    level.zones.forEach((z) => expect(area(intersection(offset(hole, 0.01), z.region))).toBeGreaterThan(0.02))
    expect(evaluate(level, level.zones)).toMatchObject({ grade: 'S', installed: true })
    expect(evaluate(level, level.zones).seam).toBeLessThan(0.01)
    const filled = level.zones.map((z, i) => ({ board: z.board, region: i ? z.region : union(z.region, hole) }))
    expect(evaluate(level, filled).grade).not.toBe('S')
  })
})

describe('流程', () => {
  it('復原與重做涵蓋畫線、裁切與移動', () => {
    const start = game().doc
    ruleLine(onBoard(0, 0), onBoard(1, 0), 'aux')
    const drawn = game().doc
    clearDrawing()
    expect(board().strokes).toHaveLength(0)
    undo()
    expect(game().doc).toBe(drawn)
    undo()
    expect(game().doc).toBe(start)
    redo()
    redo()
    expect(board().strokes).toHaveLength(0)
    resetLevel()
    expect(game().past).toHaveLength(0)
  })

  it('關閉吸附後落點不會被改變', () => {
    updateSettings({ snap: false })
    const near = add(game().level.vertices[0], vec(0.01, 0.01))
    selectTool('pencil')
    setPencilMode('aux')
    click(near)
    expectMarkAt(near)
  })

  it('吸附不會洩漏圓心', () => {
    const arcOf = () => game().level.joint.find((c): c is Arc => c.t === 'arc')
    for (let i = 0; !arcOf(); i++) startLevel(3, `arc${i}`)
    zoomIn()
    const arc = arcOf()!
    const near = add(arc.c, vec(0.01, 0))
    selectTool('pencil')
    pointerDown(near)
    pointerMove(near, vec(0, 0))
    pointerUp(near)
    expectMarkAt(near)
  })

  it('視窗尺寸改變時保留玩家調整過的視野', () => {
    const { zoom } = game().view
    setViewport(3000, 2000)
    expect(game().view.zoom).toBe(zoom)
    resetView()
    const fitted = game().view.zoom
    setViewport(1500, 1000)
    expect(game().view.zoom).toBeCloseTo(fitted / 2)
  })

  it('可用種子碼開始關卡', () => {
    expect(startFromCode('4-7F3A9C')).toBe(true)
    expect(game().level.code).toBe('4-7F3A9C')
    expect(startFromCode('***')).toBe(false)
  })
})
