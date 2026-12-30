import { expect, test, type Page } from '@playwright/test'
import { fitView, parkedTools } from '../src/game/store'
import { pointAt } from '../src/geometry/primitives'
import { bounds } from '../src/geometry/region'
import { add, angleOf, dist, lerp, polar, sub, toWorld, vec, wrapAngle, type Vec } from '../src/geometry/vec'
import { generateLevel } from '../src/level/generator'
import { compassHead, compassTip, type Compass } from '../src/tools/compass'
import { edgePoint, RULER_LENGTH, type Ruler } from '../src/tools/ruler'

const workbenchReady = (page: Page) => page.locator('.workbench[data-ready]').waitFor()

/** 以世界座標驅動真實滑鼠；工具位置由測試自行推算，不讀取遊戲內部狀態。 */
class Player {
  private constructor(private page: Page, private toScreen: (p: Vec) => Vec, private ruler: Ruler, private compass: Compass) {}

  static async open(page: Page, seed: string) {
    page.on('pageerror', (e) => { throw e })
    await page.addInitScript(() => localStorage.setItem('craftometry', JSON.stringify({ seenHelp: true, settings: { sound: false } })))
    await page.goto(`/?seed=1-${seed}`)
    await workbenchReady(page)
    const box = (await page.locator('.workbench canvas').boundingBox())!
    const level = generateLevel({ difficulty: 1, seed })
    const fitted = fitView(level, { w: box.width, h: box.height })
    // 縮小視野，讓直尺兩端的把手都在畫面內
    await page.mouse.move(box.x + 100, box.y + 100)
    await page.mouse.wheel(0, 450)
    const zoom = fitted.zoom * Math.exp(-450 * 0.0015)
    const view = { zoom, x: fitted.x + 100 / fitted.zoom - 100 / zoom, y: fitted.y + 100 / fitted.zoom - 100 / zoom }
    const toScreen = (p: Vec) => vec(box.x + (p.x - view.x) * view.zoom, box.y + (p.y - view.y) * view.zoom)
    const { ruler, compass } = parkedTools(level)
    return { level, player: new Player(page, toScreen, ruler, compass) }
  }

  pick = (name: string) => this.page.getByRole('button', { name, exact: true }).click()

  async drag(from: Vec, ...path: Vec[]) {
    const { mouse } = this.page
    const go = async (p: Vec, steps = 1) => { const s = this.toScreen(p); await mouse.move(s.x, s.y, { steps }) }
    await go(from)
    await mouse.down()
    for (const p of path) await go(p, 2)
    await mouse.up()
  }

  /** 先在原地轉向再移動，直尺才不會伸出畫面；最後對準第二點微調。 */
  async alignRuler(a: Vec, b: Vec) {
    await this.pick('直尺')
    const direction = angleOf(sub(b, a))
    await this.turnRuler(direction)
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
    await this.pick('開口')
    await this.drag(this.compass.needle, from)
    this.compass = { ...this.compass, needle: from }
    await this.drag(compassTip(this.compass), to)
    this.compass = { needle: from, angle: angleOf(sub(to, from)), r: dist(from, to) }
    await this.drag(from, origin)
    this.compass = { ...this.compass, needle: origin }
    await this.pick('畫弧')
    const tip = compassTip(this.compass)
    const end = this.compass.angle + 0.6 / this.compass.r
    await this.drag(tip, add(origin, polar(end, this.compass.r)))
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
    await this.pick('開口')
    const head = compassHead(this.compass)
    await this.drag(head, add(head, sub(compassTo, this.compass.needle)))
    this.compass = { ...this.compass, needle: compassTo }
  }
}

test('以滑鼠完成作圖、裁切、安裝與提交，取得 S', async ({ page }) => {
  const { level, player } = await Player.open(page, 'E2E')
  const box = bounds(level.target.flat())
  const shift = sub(level.boards[0].pose.pos, lerp(box.min, box.max, 0.5))
  const corners = level.outline.map((c) => pointAt(c, 0))
  const start = add(corners[0], shift)

  await player.mark(start)
  let from = start
  for (let i = 0; i < corners.length; i++) {
    const last = i === corners.length - 1
    const to = last ? start : await player.carry(corners[i], corners[i + 1], from)
    await player.cutLine(from, to)
    from = to
  }
  await page.screenshot({ path: 'test-results/drawn.png' })

  await player.pick('裁切')
  await expect(page.getByRole('button', { name: '確認裁切' })).toBeDisabled()
  const center = lerp(box.min, box.max, 0.5)
  await player.drag(add(center, shift))
  await page.screenshot({ path: 'test-results/faces.png' })
  await player.pick('確認裁切')
  await player.clearTools(vec(0, 6.5), vec(8, 6))
  await player.pick('移動')
  await player.drag(add(center, shift), add(center, vec(0.1, 0.08)))
  await player.pick('提交')
  await expect(page.locator('.grade')).toHaveText('S')
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'test-results/result.png' })
  await player.pick('下一關')
  await expect(page.locator('.result')).toHaveCount(0)
})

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

test('手機尺寸：介面不溢出，提交空關卡得到 D', async ({ page }) => {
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
  await expect(page.locator('.grade')).toHaveText('D')
  await page.getByRole('button', { name: '重試' }).click()
  await expect(page.locator('.result')).toHaveCount(0)
})
