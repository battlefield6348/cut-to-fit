import { Container, Graphics, Text } from 'pixi.js'
import { add, dist, lerp, norm, perp, scale, sub, type Vec } from '../geometry/vec'
import { compassHead, compassTip, type Compass } from '../tools/compass'
import { RULER_LENGTH, RULER_WIDTH } from '../tools/ruler'
import { arcFrom, px, U } from './draw'

const BRASS = 0xc9a24f
const STEEL = 0x8f9294
const OUTLINE = 0x3b322a

export function createRuler(): Container {
  const root = new Container()
  const body = new Graphics()
  const [x0, x1] = [-0.6, RULER_LENGTH + 0.6]
  body.roundRect(px(x0) + 5, 7, px(x1 - x0), px(RULER_WIDTH), 8).fill({ color: 0x2a1c0e, alpha: 0.22 })
  body.roundRect(px(x0), 0, px(x1 - x0), px(RULER_WIDTH), 7).fill({ color: 0xeccb8c, alpha: 0.93 })
  body.rect(px(x0) + 2, px(RULER_WIDTH) - 9, px(x1 - x0) - 4, 6).fill({ color: 0xa9743a, alpha: 0.4 })
  body.rect(px(x0), 0, px(x1 - x0), 1.2).fill({ color: OUTLINE, alpha: 0.9 })
  body.roundRect(px(x0), 0, px(x1 - x0), px(RULER_WIDTH), 7).stroke({ width: 1.5, color: OUTLINE, alpha: 0.7, alignment: 1 })
  for (let mm = 0; mm <= RULER_LENGTH * 10; mm++) {
    const h = mm % 10 === 0 ? 0.62 : mm % 5 === 0 ? 0.44 : 0.28
    body.moveTo(px(mm / 10), 0).lineTo(px(mm / 10), px(h))
  }
  body.stroke({ width: 1, color: OUTLINE, alpha: 0.85 })
  root.addChild(body)
  for (let cm = 0; cm <= RULER_LENGTH; cm++) {
    const label = new Text({ text: String(cm), style: { fontFamily: 'Georgia, serif', fontSize: 40, fill: OUTLINE } })
    label.scale.set(0.5)
    label.anchor.set(0.5, 0)
    label.position.set(px(cm), px(0.7))
    root.addChild(label)
  }
  // 兩端的黃銅旋轉把手
  for (const x of [0, RULER_LENGTH]) {
    const knob = new Graphics()
    knob.circle(px(x), px(1.75), 15).fill(BRASS).stroke({ width: 1.5, color: 0x6b5120 })
    arcFrom(knob, px(x), px(1.75), 8, -2.4, 1.6).stroke({ width: 2.2, color: 0x4d3a14 })
    knob.poly([px(x) - 5, px(1.75) + 13, px(x) - 4, px(1.75) + 4, px(x) + 4, px(1.75) + 9]).fill(0x4d3a14)
    root.addChild(knob)
  }
  return root
}

function leg(g: Graphics, from: Vec, to: Vec, tipColor: number) {
  const dir = norm(sub(to, from))
  const side = perp(dir)
  const L = dist(from, to)
  const at = (t: number, s: number) => add(add(from, scale(dir, t)), scale(side, s))
  const poly = (pts: Vec[]) => g.poly(pts.flatMap((p) => [px(p.x), px(p.y)]))
  poly([at(0, -0.24), at(L - 1.5, -0.16), at(L - 1.5, 0.16), at(0, 0.24)]).fill(STEEL).stroke({ width: 1.5, color: OUTLINE })
  poly([at(0.3, -0.15), at(L - 1.6, -0.08), at(L - 1.6, 0), at(0.3, 0)]).fill({ color: 0xd6d8d9, alpha: 0.6 })
  poly([at(L - 1.5, -0.2), at(L - 0.8, -0.13), at(L - 0.8, 0.13), at(L - 1.5, 0.2)]).fill(BRASS).stroke({ width: 1.2, color: OUTLINE })
  poly([at(L - 0.8, -0.1), at(L, 0), at(L - 0.8, 0.1)]).fill(tipColor).stroke({ width: 1, color: OUTLINE })
}

export function drawCompass(g: Graphics, c: Compass, pen: Vec, active: boolean, showRim: boolean, zoom: number) {
  g.clear()
  const [head, tip] = [compassHead(c), compassTip(c)]
  const unit = U / zoom
  if (showRim) {
    const steps = 72
    for (let i = 0; i < steps; i += 2) {
      const [a, b] = [i, i + 1].map((k) => (k / steps) * Math.PI * 2)
      g.moveTo(px(c.needle.x + Math.cos(a) * c.r), px(c.needle.y + Math.sin(a) * c.r))
      g.lineTo(px(c.needle.x + Math.cos(b) * c.r), px(c.needle.y + Math.sin(b) * c.r))
    }
    g.stroke({ width: 1.2 * unit, color: 0x5f7a6b, alpha: 0.6 })
  }
  const shadow = { x: 0.18, y: 0.28 }
  for (const foot of [c.needle, tip]) {
    const from = add(head, shadow)
    g.moveTo(px(from.x), px(from.y)).lineTo(px(foot.x), px(foot.y))
  }
  g.stroke({ width: 16, color: 0x2a1c0e, alpha: 0.14, cap: 'round' })

  leg(g, head, tip, 0x2c2a28)
  leg(g, head, c.needle, 0xe4e6e7)
  // 調節螺桿
  const [s1, s2] = [lerp(head, c.needle, 0.32), lerp(head, tip, 0.32)]
  g.moveTo(px(s1.x), px(s1.y)).lineTo(px(s2.x), px(s2.y)).stroke({ width: 5, color: BRASS })
  const mid = lerp(s1, s2, 0.5)
  g.circle(px(mid.x), px(mid.y), 8).fill(BRASS).stroke({ width: 1.2, color: OUTLINE })
  const up = norm(sub(head, lerp(c.needle, tip, 0.5)))
  const knob = add(head, scale(up, 0.75))
  g.moveTo(px(head.x), px(head.y)).lineTo(px(knob.x), px(knob.y)).stroke({ width: 15, color: 0x55585a, cap: 'round' })
  g.circle(px(head.x), px(head.y), 26).fill(0x6f7375).stroke({ width: 2, color: OUTLINE })
  g.circle(px(head.x), px(head.y), 11).fill(BRASS).stroke({ width: 1.5, color: OUTLINE })
  // 三個把手：綠＝移動針腳，紅＝調整開口，琥珀＝畫弧
  const alpha = active ? 1 : 0.6
  const [x, y] = [px(pen.x), px(pen.y)]
  g.moveTo(px(tip.x), px(tip.y)).lineTo(x, y).stroke({ width: 1.5 * unit, color: 0xa06a10, alpha: 0.6 * alpha })
  g.circle(x, y, 13 * unit).fill({ color: 0xffd67e, alpha }).stroke({ width: 2 * unit, color: 0x8a5a0c, alpha })
  arcFrom(g, x - 5 * unit, y + 5 * unit, 9 * unit, -Math.PI / 2 - 0.2, 0.2).stroke({ width: 2.2 * unit, color: 0x6b4408, alpha })
  const ring = 9 * unit
  g.circle(px(c.needle.x), px(c.needle.y), ring).stroke({ width: 1.5 * unit, color: 0x46705a, alpha })
  g.circle(px(tip.x), px(tip.y), ring).stroke({ width: 1.5 * unit, color: 0xb23a24, alpha })
}

/** 鉛筆尖位於原點。 */
export function createPencil(): Container {
  const g = new Graphics()
  const L = 230
  g.poly([0, 0, 26, -9, 26, 9]).fill(0xe9c792)
  g.poly([0, 0, 9, -3.2, 9, 3.2]).fill(0x2c2a28)
  g.rect(26, -9, L - 60, 18).fill(0xf0a92e)
  g.rect(26, -9, L - 60, 6).fill({ color: 0xffd073, alpha: 0.8 })
  g.rect(26, 4, L - 60, 5).fill({ color: 0xb9741a, alpha: 0.6 })
  g.rect(L - 34, -9.5, 18, 19).fill(0xb7babb)
  g.roundRect(L - 16, -9, 17, 18, 5).fill(0xe08d86)
  g.poly([0, 0, 26, -9, L - 1, -9, L + 1, 9, 26, 9]).stroke({ width: 1.2, color: OUTLINE, alpha: 0.7 })
  g.rotation = -0.85
  const root = new Container()
  root.addChild(g)
  return root
}

