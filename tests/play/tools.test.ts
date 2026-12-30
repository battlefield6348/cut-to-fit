import { beforeEach, describe, expect, it } from 'vitest'
import { flattenLoop, pointAt, type Arc } from '../../src/geometry/primitives'
import { area, bounds, difference, edges, intersection, makeRegion, offset, transformRegion, union, type Region } from '../../src/geometry/region'
import { add, cross, dist, inversePose, lerp, norm, sub, toWorld, vec, type Vec } from '../../src/geometry/vec'
import { penHandle, pointerCancel, pointerDown, pointerMove, pointerUp } from '../../src/game/controller'
import { beginCut, clearDrawing, confirmCut, finishMerge, redo, resetLevel, resetView, resumeWork, selectTool, setCompassMode, setPencilMode, setViewport, startFromCode, startLevel, submit, toggleFace, undo, updateSettings, useGame } from '../../src/game/store'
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
    const grip = sub(penHandle(game().compass, game().view.zoom), compassTip(game().compass))
    dragTo(add(compassTip(game().compass), grip), ...[0.25, 0.3, 0.35, 0.4, 0.45, 0.5].map((t) => add(at(t), grip)))
    const last = game().doc.bench.at(-1)!.geom
    if (last.t !== 'line') throw new Error('應為直線')
    expect(Math.min(dist(last.a, at(0.2)), dist(last.b, at(0.2)))).toBeLessThan(1e-6)
    expect(Math.min(dist(last.a, at(0.5)), dist(last.b, at(0.5)))).toBeLessThan(1e-6)
  })
})

describe('碰什麼就操作什麼', () => {
  it('不選鉛筆也能沿尺邊畫線，點一下線就成為裁切線', () => {
    alignRuler(onBoard(-3, 0), onBoard(3, 0))
    selectTool('hand')
    const [a, b] = [1, 5].map((t) => edgePoint(game().ruler, t))
    const { ruler } = game()
    dragTo(a, lerp(a, b, 0.5), b)
    expect(game().ruler, '拖尺邊不會移動直尺').toEqual(ruler)
    expect(board().strokes).toMatchObject([{ kind: 'aux', geom: { t: 'line' } }])
    click(lerp(a, b, 0.5))
    expect(board().strokes.some((s) => s.kind === 'cut')).toBe(true)
    click(lerp(a, b, 0.5))
    expect(board().strokes.some((s) => s.kind === 'cut')).toBe(false)
  })

  it('使用直尺或圓規時，可以直接拖動木條', () => {
    moveRulerTo(vec(0, 30))
    moveCompass(vec(0, 60))
    const { pos } = board().pose
    const grab = onBoard(0, 0)
    dragTo(grab, add(grab, vec(1, 7)))
    const moved = game().doc.pieces.find((p) => p.board === 0)!
    expect(dist(moved.pose.pos, add(pos, vec(1, 7)))).toBeLessThan(0.1)
    expect(game().tool).toBe('hand')
  })

  it('握著鉛筆也能挪動直尺，且不會放下鉛筆', () => {
    moveRulerTo(vec(0, 30))
    selectTool('pencil')
    const { pos } = game().ruler
    const grab = toWorld(game().ruler, vec(7, 1.2))
    dragTo(grab, add(grab, vec(2, 3)))
    expect(dist(game().ruler.pos, add(pos, vec(2, 3)))).toBeLessThan(0.1)
    expect(game().tool).toBe('pencil')
  })

  it('手指輕點時的晃動不會移動木條；第二指落下會還原工具', () => {
    const before = game().doc
    const p = onBoard(0, 0)
    const px = 1 / game().view.zoom
    moveRulerTo(vec(0, 30))
    moveCompass(vec(0, 60))
    pointerDown(p, { shift: false, touch: true })
    pointerMove(add(p, vec(6 * px, 0)), vec(6, 0), { shift: false, touch: true })
    pointerUp(add(p, vec(6 * px, 0)))
    expect(game().doc).toBe(before)
    const { ruler } = game()
    const grab = toWorld(ruler, vec(7, 1.2))
    pointerDown(grab, { shift: false, touch: true })
    pointerMove(add(grab, vec(3, 3)), vec(0, 0), { shift: false, touch: true })
    expect(game().lens, '觸控時顯示放大鏡').not.toBeNull()
    pointerCancel()
    expect(game().ruler).toEqual(ruler)
    expect(game().lens).toBeNull()
  })

  it('直式畫面把木條排在放樣圖下方，轉回橫式即恢復；題目不變', () => {
    const wide = game().level
    setViewport(390, 600)
    const tall = game().level
    const bottom = bounds(tall.target.flat()).max.y
    tall.boards.forEach((b) => expect(bounds(transformRegion(b.region, b.pose).flat()).min.y).toBeGreaterThan(bottom))
    expect(tall.zones).toEqual(wide.zones)
    setViewport(1280, 640)
    expect(game().level).toEqual(wide)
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

  it('點線只指定相鄰交點之間的線段，再點一次取消', () => {
    openCompass(onBoard(0, 0), onBoard(1.2, 0))
    sweep(7)
    alignRuler(onBoard(-3, 0), onBoard(3, 0))
    ruleLine(onBoard(-3, 0), onBoard(3, 0), 'aux')
    selectTool('hand')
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
    expect(evaluate(level, level.zones).gapWidth).toBeLessThan(0.01)
    const filled = level.zones.map((z, i) => ({ board: z.board, region: i ? z.region : union(z.region, hole) }))
    expect(evaluate(level, filled).grade).not.toBe('S')
  })
})

describe('合併時的碰撞', () => {
  /** 直接指定兩片裁切後的形狀（以放樣圖位置表示）再提交。 */
  const join = (shape: (zone: Region, i: number) => Region) => {
    const { level, doc } = game()
    const pieces = doc.pieces.map((p) => ({ ...p, region: transformRegion(shape(level.zones[p.board].region, p.board), inversePose(level.boards[p.board].home)) }))
    useGame.setState({ doc: { ...doc, pieces } })
    submit()
    finishMerge()
    return game().outcome!
  }
  const overlap = () => {
    const [a, b] = game().doc.pieces.map((p) => transformRegion(p.region, p.pose))
    return offset(intersection(a, b), -0.061)
  }

  it('所有類型切得剛好時都能到位', () => {
    for (let i = 0; i < 100; i++) {
      startLevel(((i % 5) + 1) as 1, `fit${i}`)
      expect(join((z) => z), game().level.code).toMatchObject({ grade: 'S', jammed: false, contact: [] })
    }
  })

  /** 不照虛線切：讓第 through 片一路通到外形另一側，另一片頂著它的側邊。 */
  const runThrough = (through: number) => {
    const { level } = game()
    const strip = transformRegion(level.boards[through].region, level.boards[through].home)
    const long = intersection(strip, level.target)
    return (_: Region, i: number) => (i === through ? long : difference(level.target, long))
  }

  it('牆角可以不照虛線切：任一片通到底都能拿 S', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 150; i++) {
      startLevel(((i % 4) + 1) as 1, `free${i}`)
      const { type, corner, code } = game().level
      if (type !== 'I' && type !== 'J' && type !== 'L') continue
      for (const through of [0, 1]) {
        resetLevel()
        expect(join(runThrough(through)), code).toMatchObject({ grade: 'S', jammed: false })
      }
      seen.add(`${type}${corner}`)
    }
    expect(seen.size).toBe(6)
  })

  it('大小板兩片寬度差 1.5 倍以上，寬的可能在左或在右，內外牆角都有', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 150; i++) {
      startLevel(2, `size${i}`)
      const { type, corner, boards } = game().level
      if (type !== 'L') continue
      const [a, b] = boards.map((x) => bounds(x.region.flat()).max.y)
      expect(Math.max(a, b) / Math.min(a, b)).toBeGreaterThan(1.49)
      expect(Math.max(a, b) / Math.min(a, b)).toBeLessThan(2.01)
      seen.add(`${corner}${a > b}`)
    }
    expect(seen.size).toBe(4)
  })

  it('一段直、一段斜的接縫也能拿 S', () => {
    for (let i = 0; game().level.type !== 'I'; i++) startLevel(1, `mix${i}`)
    const { level } = game()
    const [a, b] = level.zones.map((z) => z.region)
    const long = intersection(transformRegion(level.boards[1].region, level.boards[1].home), level.target)
    // 右片只通過一半：接縫前半沿右片側邊，後半回到原本的斜口
    const mid = pointAt(level.joint[0], 0.5)
    const bite = intersection(difference(long, b), transformRegion(makeRegion([vec(-20, -20), vec(20, -20), vec(20, 0), vec(-20, 0)]), { pos: mid, rot: 0 }))
    expect(area(bite)).toBeGreaterThan(0.5)
    expect(join((_, k) => (k ? union(b, bite) : difference(a, bite)))).toMatchObject({ grade: 'S', jammed: false })
  })

  it('外形不符就不是 S：少一角或凸出一塊', () => {
    for (let i = 0; i < 20; i++) {
      startLevel(1, `shape${i}`)
      const corner = game().level.boards.map((b) => toWorld(b.home, vec(0, 0)))[0]
      const hole = makeRegion([[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]].map(([x, y]) => add(corner, vec(x, y))))
      expect(join((z, k) => (k ? z : difference(z, hole))).grade).not.toBe('S')
    }
  })

  it('多留木料會卡住：停在碰到的地方，不重疊也不穿過去', () => {
    for (let i = 0; i < 60; i++) {
      startLevel(((i % 5) + 1) as 1, `jam${i}`)
      const homes = game().level.boards.map((b) => b.home)
      const r = join((z, k) => (k ? z : intersection(offset(z, 0.3), transformRegion(game().level.boards[k].region, homes[k]))))
      expect(r.jammed, game().level.code).toBe(true)
      expect(r.grade).not.toBe('S')
      expect(area(r.contact), game().level.code).toBeGreaterThan(0)
      expect(overlap(), game().level.code).toEqual([])
      const moved = game().doc.pieces.map((p) => dist(p.pose.pos, homes[p.board].pos))
      expect(Math.max(...moved)).toBeLessThan(8)
    }
  })

  it('切太多不會卡住，只留下縫隙', () => {
    for (let i = 0; i < 20; i++) {
      startLevel(1, `loose${i}`)
      const r = join((z, k) => (k ? z : offset(z, -0.2)))
      expect(r).toMatchObject({ jammed: false, contact: [] })
      expect(area(r.gap)).toBeGreaterThan(0.5)
    }
  })

  it('沒有挖出管線的位置會被管線擋住', () => {
    for (let i = 0; game().level.type !== 'K'; i++) startLevel(2, `pipe${i}`)
    const hole = makeRegion(flattenLoop([game().level.pipe!]))
    const half = (z: Region) => intersection(union(z, hole), offset(z, 0.5))
    const r = join((z, k) => (k ? z : half(z)))
    expect(r.jammed).toBe(true)
    const piece = game().doc.pieces.find((p) => p.board === 0)!
    expect(offset(intersection(transformRegion(piece.region, piece.pose), hole), -0.061)).toEqual([])
  })
})

describe('縫隙標示', () => {
  const nudged = (d: number) => {
    const { level } = game()
    return evaluate(level, level.zones.map((z, i) => ({ board: z.board, region: i ? transformRegion(z.region, { pos: vec(d, 0), rot: 0 }) : z.region })))
  }

  it('捨入誤差造成的細縫不標示', () => {
    for (let i = 0; i < 20; i++) {
      startLevel(1, `hair${i}`)
      expect(nudged(2e-5)).toMatchObject({ grade: 'S', gap: [] })
    }
  })

  it('真正的缺口仍完整標示', () => {
    const r = nudged(0.2)
    expect(r.gapArea).toBeGreaterThan(0.3)
    expect(area(r.gap)).toBeCloseTo(r.gapArea, 1)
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
