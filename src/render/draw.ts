import { Graphics, Matrix, type Texture } from 'pixi.js'
import { flatten, type Geom } from '../geometry/primitives'
import { components, type Region } from '../geometry/region'
import { dist, lerp, type Vec } from '../geometry/vec'
import type { Stroke } from '../tools/drawing'

/** 向量圖形的內部解析度：每公分 50 單位，讓 Pixi 的圓角與文字保持細緻。 */
export const U = 50

export const px = (v: number) => v * U
const flat = (pts: Vec[]) => pts.flatMap((p) => [px(p.x), px(p.y)])

export interface Paint { color?: number; alpha?: number; texture?: Texture; textureScale?: number }

export function fillRegion(g: Graphics, region: Region, { color = 0xffffff, alpha = 1, texture, textureScale = 0.5 }: Paint) {
  if (!region.length) return
  for (const [outer, ...holes] of components(region)) {
    g.poly(flat(outer))
    g.fill(texture ? { texture, color, alpha, textureSpace: 'global', matrix: new Matrix().scale(textureScale, textureScale) } : { color, alpha })
    for (const h of holes) g.poly(flat(h)).cut()
  }
}

export interface Pen { width: number; color: number; alpha?: number }

export function strokeRegion(g: Graphics, region: Region, pen: Pen) {
  for (const p of region) g.poly(flat(p)).stroke({ ...pen, join: 'round' })
}

export function strokePath(g: Graphics, pts: Vec[], pen: Pen) {
  if (pts.length < 2) return
  g.moveTo(px(pts[0].x), px(pts[0].y))
  for (const p of pts.slice(1)) g.lineTo(px(p.x), px(p.y))
  g.stroke({ ...pen, cap: 'round', join: 'round' })
}

export function dashPath(g: Graphics, pts: Vec[], pen: Pen, on: number, off: number) {
  let left = on
  let drawing = true
  for (let i = 1; i < pts.length; i++) {
    const total = dist(pts[i - 1], pts[i])
    for (let at = 0; at < total - 1e-9; ) {
      const step = Math.min(left, total - at)
      if (drawing) {
        const [a, b] = [lerp(pts[i - 1], pts[i], at / total), lerp(pts[i - 1], pts[i], (at + step) / total)]
        g.moveTo(px(a.x), px(a.y)).lineTo(px(b.x), px(b.y))
      }
      at += step
      left -= step
      if (left < 1e-9) {
        drawing = !drawing
        left = drawing ? on : off
      }
    }
  }
  g.stroke({ ...pen, cap: 'butt' })
}

const GRAPHITE = 0x3a3733
const CUT = 0xb23a24

/** 線寬以螢幕像素為準，放大時線條不會變粗而遮住細節。 */
export function drawStroke(g: Graphics, geom: Geom, kind: Stroke['kind'], zoom: number) {
  const unit = U / zoom
  if (geom.t === 'mark') {
    const s = 4.5 / zoom
    const { p } = geom
    const pen = { width: 1.4 * unit, color: GRAPHITE, alpha: 0.9 }
    strokePath(g, [{ x: p.x - s, y: p.y - s }, { x: p.x + s, y: p.y + s }], pen)
    strokePath(g, [{ x: p.x - s, y: p.y + s }, { x: p.x + s, y: p.y - s }], pen)
    return
  }
  const pts = flatten(geom, 0.004)
  if (kind === 'cut') {
    strokePath(g, pts, { width: 4.5 * unit, color: 0xfff3d6, alpha: 0.55 })
    dashPath(g, pts, { width: 2.4 * unit, color: CUT }, 9 / zoom, 5 / zoom)
    return
  }
  strokePath(g, pts, { width: 2.4 * unit, color: GRAPHITE, alpha: 0.18 })
  strokePath(g, pts, { width: 1.2 * unit, color: GRAPHITE, alpha: 0.78 })
}

/** Pixi 的 arc 會自前一點連線；先移到弧的起點避免多餘線段。 */
export const arcFrom = (g: Graphics, x: number, y: number, r: number, from: number, to: number) =>
  g.moveTo(x + Math.cos(from) * r, y + Math.sin(from) * r).arc(x, y, r, from, to)
