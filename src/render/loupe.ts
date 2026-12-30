import type { Vec } from '../geometry/vec'

const SIZE = 124
const MAGNIFY = 2.2
/** 放大鏡中心與手指的距離，讓它不被手指與手掌遮住。 */
const LIFT = 118

/** 觸控放大鏡：把主畫面上手指遮住的位置放大顯示在旁邊。 */
export class Loupe {
  private el = document.createElement('canvas')
  private ctx = this.el.getContext('2d')!
  private dpr = Math.min(2, devicePixelRatio)

  constructor(private source: HTMLCanvasElement) {
    this.el.className = 'loupe'
    this.el.setAttribute('aria-hidden', 'true')
    this.el.width = this.el.height = SIZE * this.dpr
    source.parentElement!.append(this.el)
  }

  /** target：要放大的位置；finger：手指位置，皆為畫面座標。 */
  show(target: Vec, finger: Vec, { w, h }: { w: number; h: number }) {
    const { ctx, source, dpr } = this
    const ratio = source.width / w
    const span = SIZE / MAGNIFY
    ctx.fillStyle = '#e6d3b8'
    ctx.fillRect(0, 0, this.el.width, this.el.height)
    ctx.drawImage(source, (target.x - span / 2) * ratio, (target.y - span / 2) * ratio, span * ratio, span * ratio, 0, 0, this.el.width, this.el.height)
    ctx.strokeStyle = '#b23a24'
    ctx.lineWidth = 1.2 * dpr
    const c = (SIZE * dpr) / 2
    ctx.beginPath()
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(c + dx * 7 * dpr, c + dy * 7 * dpr)
      ctx.lineTo(c + dx * 16 * dpr, c + dy * 16 * dpr)
    }
    ctx.stroke()
    // 上方放不下時改到旁邊
    const above = finger.y - LIFT > SIZE / 2
    const side = finger.x > w / 2 ? -LIFT : LIFT
    const x = Math.min(w - SIZE / 2 - 6, Math.max(SIZE / 2 + 6, finger.x + (above ? 0 : side)))
    const y = Math.min(h - SIZE / 2 - 6, Math.max(SIZE / 2 + 6, above ? finger.y - LIFT : finger.y))
    this.el.style.transform = `translate(${x - SIZE / 2}px, ${y - SIZE / 2}px)`
    this.el.style.visibility = 'visible'
  }

  hide() {
    this.el.style.visibility = 'hidden'
  }

  destroy() {
    this.el.remove()
  }
}
