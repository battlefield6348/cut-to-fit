import { expect, test, type CDPSession, type Page } from '@playwright/test'
import { penHandle } from '../src/game/controller'
import { arrangeFor, fitView, parkedTools, worldBox } from '../src/game/store'
import { pointAt } from '../src/geometry/primitives'
import { boundaryDistance, bounds, contains, corners, edges, transformRegion } from '../src/geometry/region'
import { add, angleOf, dist, lerp, polar, sub, toLocal, toWorld, vec, wrapAngle, type Vec } from '../src/geometry/vec'
import { generateLevel } from '../src/level/generator'
import type { Level } from '../src/level/types'
import { compassHead, compassTip, type Compass } from '../src/tools/compass'
import { edgePoint, RULER_LENGTH, type Ruler } from '../src/tools/ruler'

const workbenchReady = (page: Page) => page.locator('.workbench[data-ready]').waitFor()

/** 以世界座標驅動真實滑鼠；工具位置由測試自行推算，不讀取遊戲內部狀態。 */
class Player {
  private constructor(private page: Page, private toScreen: (p: Vec) => Vec, private zoom: number, private ruler: Ruler, private compass: Compass, private touch: CDPSession | null) {}

  static async open(page: Page, seed: string, phone = false) {
    page.on('pageerror', (e) => { throw e })
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1800, height: 1060 })
    await page.addInitScript(() => localStorage.setItem('craftometry', JSON.stringify({ seenHelp: true, settings: { sound: false } })))
    await page.goto(`/?seed=1-${seed}`)
    await workbenchReady(page)
    const box = (await page.locator('.workbench canvas').boundingBox())!
    const viewport = { w: box.width, h: box.height }
    const level = arrangeFor(generateLevel({ difficulty: 1, seed }), viewport)
    const fitted = fitView(level, viewport)
    // 滑鼠測試以畫面中央縮小視野，讓直尺朝任何方向時兩端把手都在畫布內；手機維持預設視野
    const wheel = phone ? 0 : 450
    const mid = { x: Math.round(box.width / 2), y: Math.round(box.height / 2) }
    await page.mouse.move(box.x + mid.x, box.y + mid.y)
    if (wheel) await page.mouse.wheel(0, wheel)
    const zoom = fitted.zoom * Math.exp(-wheel * 0.0015)
    const view = { zoom, x: fitted.x + mid.x / fitted.zoom - mid.x / zoom, y: fitted.y + mid.y / fitted.zoom - mid.y / zoom }
    const toScreen = (p: Vec) => vec(box.x + (p.x - view.x) * view.zoom, box.y + (p.y - view.y) * view.zoom)
    const { ruler, compass } = parkedTools(level)
    return { level, player: new Player(page, toScreen, zoom, ruler, compass, phone ? await page.context().newCDPSession(page) : null) }
  }

  /** 下一次觸控拖曳放開前要存的截圖。 */
  snapshot: string | null = null

  /** 直接觸發按鈕，不等動畫穩定；作圖動輒上百次切換工具。 */
  pick = (name: string) => this.page.getByRole('button', { name, exact: true }).dispatchEvent('click')

  async drag(from: Vec, ...path: Vec[]) {
    const { mouse } = this.page
    const go = async (p: Vec, steps = 1) => { const s = this.toScreen(p); await mouse.move(s.x, s.y, { steps }) }
    const at = this.toScreen(from)
    const onCanvas = await this.page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, at)
    expect(onCanvas, `起點 ${JSON.stringify(at)} 應在畫布上`).toBe('CANVAS')
    if (this.touch) {
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Vec) =>
        this.touch!.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [this.toScreen(p)] : [] })
      await send('touchStart', from)
      let last = from
      for (const p of path) {
        for (const k of [0.5, 1]) await send('touchMove', lerp(last, p, k))
        last = p
      }
      if (this.snapshot) await this.page.screenshot({ path: this.snapshot })
      this.snapshot = null
      return void await send('touchEnd')
    }
    await go(from)
    await mouse.down()
    for (const p of path) await go(p, 2)
    await mouse.up()
  }

  /** 先移到第一點再轉向；在原處轉向可能把尺尾甩出畫布。 */
  async alignRuler(a: Vec, b: Vec) {
    await this.pick('直尺')
    const direction = angleOf(sub(b, a))
    const grab = toWorld(this.ruler, vec(7, 1.2))
    await this.drag(grab, add(grab, sub(a, this.ruler.pos)))
    this.ruler = { ...this.ruler, pos: a }
    await this.turnRuler(direction)
  }

  private async turnRuler(direction: number) {
    const { pos, rot } = this.ruler
    const knob = add(edgePoint(this.ruler, RULER_LENGTH), polar(rot + Math.PI / 2, 1.6))
    const turn = wrapAngle(direction - rot)
    const at = (k: number) => add(pos, polar(angleOf(sub(knob, pos)) + turn * k, dist(knob, pos)))
    await this.drag(knob, at(0.33), at(0.66), at(1))
    this.ruler = { ...this.ruler, rot: rot + turn }
  }

  async carry(from: Vec, to: Vec, origin: Vec): Promise<Vec> {
    await this.pick('圓規')
    await this.drag(this.compass.needle, from)
    this.compass = { ...this.compass, needle: from }
    await this.drag(compassTip(this.compass), to)
    this.compass = { needle: from, angle: angleOf(sub(to, from)), r: dist(from, to) }
    await this.drag(from, origin)
    this.compass = { ...this.compass, needle: origin }
    const tip = compassTip(this.compass)
    const end = this.compass.angle + 0.6 / this.compass.r
    const pen = penHandle(this.compass, this.zoom)
    await this.drag(pen, add(origin, polar(end, dist(pen, origin))))
    this.compass = { ...this.compass, angle: end }
    return tip
  }

  async mark(p: Vec) {
    await this.pick('鉛筆')
    await this.pick('輔助線')
    await this.drag(p)
  }

  async cutLine(a: Vec, b: Vec) {
    await this.alignRuler(a, b)
    await this.pick('鉛筆')
    await this.pick('裁切線')
    await this.drag(a, lerp(a, b, 0.5), b)
  }

  async clearTools(rulerTo: Vec, compassTo: Vec) {
    await this.pick('直尺')
    const grab = toWorld(this.ruler, vec(7, 1.2))
    await this.drag(grab, add(grab, sub(rulerTo, this.ruler.pos)))
    this.ruler = { ...this.ruler, pos: rulerTo }
    await this.pick('圓規')
    const head = compassHead(this.compass)
    await this.drag(head, add(head, sub(compassTo, this.compass.needle)))
    this.compass = { ...this.compass, needle: compassTo }
  }
}

/** 未偏轉的木條：放樣圖平移多少會與木條對齊（遠端與長邊為共同基準）。 */
function shiftTo(level: Level, i: number): Vec {
  const { pose, region } = level.boards[i]
  const frame = { pos: vec(0, 0), rot: pose.rot }
  const need = bounds(level.zones[i].region.flat().map((p) => toLocal(frame, p)))
  return add(pose.pos, toWorld(frame, sub(bounds(region.flat()).max, need.max)))
}

for (const [name, type, corner, phone] of [['榫接', 'A', undefined, false], ['外牆角斜接', 'I', 'outer', false], ['內牆角斜接', 'I', 'inner', false], ['手機觸控牆角斜接', 'I', 'inner', true]] as const) {
  test.describe(name, () => {
  test.use({ hasTouch: phone })
  const shot = (step: string) => ({ path: `test-results/${type}${corner ? `-${corner}` : ''}${phone ? '-phone' : ''}-${step}.png` })
  test(`${name}：切好左右兩片、合併並提交，取得 S`, async ({ page }) => {
    test.setTimeout(120_000) // 沒有 GPU 時，每個滑鼠事件都要等軟體繪圖
    const seed = Array.from({ length: 50 }, (_, i) => `E2E${i}`).find((s) => {
      const found = generateLevel({ difficulty: 1, seed: s })
      return found.type === type && found.corner === corner
    })!
    const { level, player } = await Player.open(page, seed, phone)
    await page.screenshot(shot('start'))
    const start = pointAt(level.joint[0], 0)
    const inside: Vec[] = []

    for (const i of [0, 1]) {
      const shift = shiftTo(level, i)
      const own = edges(level.zones[i].region)
      const board = level.boards[i]
      const rim = edges(transformRegion(board.region, board.pose))
      const ends = corners(transformRegion(board.region, board.pose))
      const origin = level.vertices.find((v) => dist(v, start) > 0.5 && ends.some((c) => dist(c, add(v, shift)) < 1e-3))!
      let from = await player.carry(origin, start, add(origin, shift))
      for (const c of level.joint) {
        const [a, b] = [pointAt(c, 0), pointAt(c, 1)]
        const to = await player.carry(a, b, from)
        // 榫口木條的側邊本來就是接合面，不必下刀
        if (phone) player.snapshot = shot('lens').path
        if (boundaryDistance(rim, lerp(from, to, 0.5)) > 1e-3) await player.cutLine(from, to)
        from = to
      }
      // 保留區中離邊界最遠的點，方便點選與拖曳
      const box = bounds(level.zones[i].region.flat())
      const grid = Array.from({ length: 900 }, (_, k) => vec(
        box.min.x + ((k % 30) / 30) * (box.max.x - box.min.x), box.min.y + (Math.floor(k / 30) / 30) * (box.max.y - box.min.y)))
      inside.push(grid.filter((p) => contains(level.zones[i].region, p)).reduce((p, q) => (boundaryDistance(own, q) > boundaryDistance(own, p) ? q : p)))
    }
    await page.screenshot(shot('drawn'))

    await player.pick('裁切')
    await expect(page.getByRole('button', { name: '確認裁切' })).toBeDisabled()
    for (const i of [0, 1]) await player.drag(add(inside[i], shiftTo(level, i)))
    await page.screenshot(shot('faces'))
    await player.pick('確認裁切')
    // 榫接先自行擺好再提交；牆角切完直接提交
    if (type === 'A') {
      const box = worldBox(level)
      await player.clearTools(vec(-7, box.max.y - 1), vec(9, box.max.y))
      for (const i of [0, 1]) await player.drag(add(inside[i], shiftTo(level, i)), add(inside[i], vec(0.1, 0.08)))
    }
    await player.pick('提交')
    for (const n of [1, 2]) {
      await page.waitForTimeout(500)
      await page.screenshot(shot(`merging-${n}`))
    }
    await expect(page.locator('.grade')).toHaveText('S')
    await page.waitForTimeout(500)
    await page.screenshot(shot('result'))
    await player.pick('下一關')
    await expect(page.locator('.result')).toHaveCount(0)
  })
  })
}

test('種子碼：輸入、網址同步與重新整理後重現', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('種子碼').fill('bad-code!')
  await page.getByRole('button', { name: '開始這一關' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('種子碼').fill('5-7f3a9c')
  await page.getByRole('button', { name: '開始這一關' }).click()
  await expect(page.locator('.seed')).toContainText('5-7F3A9C')
  expect(page.url()).toContain('?seed=5-7F3A9C')
  await expect(page.getByRole('heading', { name: '工匠手冊' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.locator('.seed')).toContainText('5-7F3A9C')
  await workbenchReady(page)
  await page.screenshot({ path: 'test-results/master.png' })
})

test('手機尺寸：介面不溢出，未裁切不能提交', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.addInitScript(() => localStorage.setItem('craftometry', JSON.stringify({ seenHelp: true })))
  await page.goto('/')
  await page.screenshot({ path: 'test-results/menu-mobile.png' })
  await page.goto('/?seed=3-MOBILE')
  await page.getByRole('button', { name: '圓規', exact: true }).click()
  await workbenchReady(page)
  await page.screenshot({ path: 'test-results/mobile.png' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: '提交' }).click()
  await expect(page.locator('.toast')).toContainText('裁切')
  await expect(page.locator('.result')).toHaveCount(0)
})
