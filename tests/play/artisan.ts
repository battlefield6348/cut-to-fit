/** 只透過指標事件遊玩的虛擬工匠；不直接改動遊戲狀態中的幾何資料。 */
import { expect } from 'vitest'
import { pointAt, reverseCurve, transform, type Arc, type Curve } from '../../src/geometry/primitives'
import { boundaryDistance, bounds, contains, edges, transformRegion } from '../../src/geometry/region'
import { add, angleOf, dist, lerp, polar, sub, toLocal, toWorld, vec, wrapAngle, type Vec } from '../../src/geometry/vec'
import { drawFullCircle, pointerDown, pointerMove, pointerUp, rotateHandle } from '../../src/game/controller'
import { beginCut, confirmCut, selectTool, setCompassMode, setPencilMode, setViewport, submit, toggleFace, useGame, zoomAt } from '../../src/game/store'
import type { Zone } from '../../src/level/types'
import { compassTip } from '../../src/tools/compass'
import { pickStroke } from '../../src/tools/drawing'
import { edgePoint, RULER_LENGTH } from '../../src/tools/ruler'

export const game = useGame.getState

export function dragTo(from: Vec, ...path: Vec[]) {
  pointerDown(from)
  let last = from
  for (const p of path) {
    pointerMove(p, vec(0, 0))
    last = p
  }
  pointerUp(last)
}
export const click = (p: Vec) => dragTo(p)

/** 高倍率加上夠大的視窗，工具不會因離開視野而被拉回。 */
export function zoomIn() {
  setViewport(40000, 40000)
  zoomAt(0, 0, 250 / game().view.zoom)
}

/** 讓刻度 0 對準 a，並旋轉至作圖邊通過 b。 */
export function alignRuler(a: Vec, b: Vec) {
  selectTool('ruler')
  moveRulerTo(a)
  const end = edgePoint(game().ruler, RULER_LENGTH - 0.2)
  const grab = add(end, polar(game().ruler.rot + Math.PI / 2, 0.3))
  const pivot = game().ruler.pos
  const turn = wrapAngle(angleOf(sub(b, pivot)) - game().ruler.rot)
  const rotated = (t: number) => add(pivot, polar(angleOf(sub(grab, pivot)) + t, dist(grab, pivot)))
  dragTo(grab, rotated(turn / 2), rotated(turn))
  expect(Math.abs(toLocal(game().ruler, b).y), `直尺應通過第二點 距離${dist(a, b).toFixed(2)}`).toBeLessThan(1e-6)
}

export function moveRulerTo(p: Vec) {
  selectTool('ruler')
  const { ruler } = game()
  const grab = toWorld(ruler, vec(7, 1.2))
  dragTo(grab, add(grab, sub(p, ruler.pos)))
}

/** 把工具放到材料與場景之外，才抓得到底下的材料。 */
function putToolsAway() {
  moveRulerTo(vec(0, 30))
  moveCompass(vec(0, 60))
  selectTool('hand')
}

export function ruleLine(a: Vec, b: Vec, mode: 'aux' | 'cut') {
  selectTool('pencil')
  setPencilMode(mode)
  dragTo(a, lerp(a, b, 0.5), b)
}

export function moveCompass(needle: Vec) {
  selectTool('compass')
  setCompassMode('open')
  dragTo(game().compass.needle, needle)
  expect(dist(game().compass.needle, needle), `針腳應落在指定點 ${JSON.stringify([needle, game().compass.needle])}`).toBeLessThan(1e-6)
}

export function openCompass(needle: Vec, tip: Vec) {
  moveCompass(needle)
  dragTo(compassTip(game().compass), tip)
}

export function sweep(angle: number) {
  selectTool('compass')
  setCompassMode('arc')
  const { compass } = game()
  const steps = Math.ceil(Math.abs(angle) / 0.5)
  const at = (i: number) => add(compass.needle, polar(compass.angle + (angle * i) / steps, compass.r))
  dragTo(compassTip(compass), ...Array.from({ length: steps }, (_, i) => at(i + 1)))
}

/** 複製向量 from→to 到 origin，並留下可吸附的弧線端點。 */
function carry(from: Vec, to: Vec, origin: Vec): Vec {
  openCompass(from, to)
  moveCompass(origin)
  const tip = compassTip(game().compass)
  expect(dist(tip, add(origin, sub(to, from))), '圓規應精確複製向量').toBeLessThan(1e-6)
  sweep(0.3 / game().compass.r)
  return tip
}

/** 定位點可能吸附到鄰近交點，後續作圖以實際標記為準。 */
function lastMark(): Vec {
  const { doc } = game()
  const newest = [...doc.bench, ...doc.pieces.flatMap((p) => p.strokes.map((s) => ({ ...s, geom: transform(s.geom, p.pose) })))].reduce((a, b) => (b.id > a.id ? b : a))
  if (newest.geom.t !== 'mark') throw new Error('最後一筆不是定位點')
  return newest.geom.p
}

/** 在圓弧上取三點，作兩條中垂線求圓心。 */
function findCenter(arc: Arc): Vec {
  putToolsAway() // 避免定位點誤貼到直尺邊緣
  selectTool('pencil')
  setPencilMode('aux')
  const pts = [0.08, 0.5, 0.92].map((u) => {
    click(pointAt({ ...arc, sweep: Math.abs(arc.sweep) > 6 ? 4.2 : arc.sweep }, u))
    return lastMark()
  })
  const bisector = (p: Vec, q: Vec) => {
    // 兩個等半徑圓的交點連線即為中垂線
    openCompass(p, lerp(p, q, 0.6))
    drawFullCircle()
    const { r } = game().compass
    moveCompass(q)
    drawFullCircle()
    const mid = lerp(p, q, 0.5)
    const n = polar(angleOf(sub(q, p)) + Math.PI / 2, Math.sqrt(r * r - dist(p, q) ** 2 / 4))
    const [near, far] = [add(mid, n), sub(mid, n)]
    const towards = dist(near, arc.c) < dist(far, arc.c)
    const [a, b] = towards ? [far, near] : [near, far]
    alignRuler(a, b)
    ruleLine(a, edgePoint(game().ruler, 14.5), 'aux')
  }
  bisector(pts[0], pts[1])
  bisector(pts[1], pts[2])
  return arc.c
}

function zoneLoop(zone: Zone): { loop: Curve[]; pipes: Arc[] } {
  const { level } = game()
  const border = edges(zone.region)
  const pipes = level.obstacles.map((o) => o[0] as Arc).filter((p) => boundaryDistance(border, pointAt(p, 0)) < 0.01)
  const rest = [...level.outline, ...level.joint].filter((c) => [0.3, 0.5, 0.7].every((u) => boundaryDistance(border, pointAt(c, u)) < 0.01))
  const loop = [rest.shift()!]
  while (rest.length) {
    const end = pointAt(loop[loop.length - 1], 1)
    const i = rest.findIndex((c) => dist(pointAt(c, 0), end) < 1e-6 || dist(pointAt(c, 1), end) < 1e-6)
    const [c] = rest.splice(i, 1)
    loop.push(dist(pointAt(c, 0), end) < 1e-6 ? c : reverseCurve(c))
  }
  return { loop, pipes }
}

/** 將材料轉到能容納輪廓的方向，回傳輪廓平移量。 */
function orientBoard(zone: Zone): Vec {
  const { level } = game()
  const need = bounds(zone.region.flat())
  const center = (b: typeof need) => lerp(b.min, b.max, 0.5)
  const directions = [0, ...level.outline.flatMap((c) => (c.t === 'line' ? [angleOf(sub(c.b, c.a))] : []))]
  for (const dir of directions.flatMap((d) => [d, d + Math.PI / 2])) {
    putToolsAway()
    const piece = () => game().doc.pieces.find((p) => p.board === zone.board)!
    click(piece().pose.pos)
    const handle = rotateHandle(piece(), game().view.zoom)
    const pivot = center(bounds(transformRegion(piece().region, piece().pose).flat()))
    const turn = wrapAngle((dir - piece().pose.rot) * 2) / 2
    dragTo(handle, ...[0.5, 1].map((k) => add(pivot, polar(angleOf(sub(handle, pivot)) + turn * k, dist(handle, pivot)))))
    const board = transformRegion(piece().region, piece().pose)
    const upright = transformRegion(zone.region, { pos: vec(0, 0), rot: -piece().pose.rot })
    const box = bounds(upright.flat())
    const mid = toWorld({ pos: vec(0, 0), rot: piece().pose.rot }, center(box))
    const shift = sub(piece().pose.pos, mid)
    const border = edges(board)
    const roomy = (p: Vec) => contains(board, p) && boundaryDistance(border, p) > 0.2
    if (zone.region.flat().every((p) => roomy(add(p, shift)))) return shift
  }
  throw new Error('材料無法容納輪廓')
}

function assignCut(c: Curve) {
  selectTool('pencil')
  setPencilMode('assign')
  for (let u = 0.01; u < 1; u += 0.02) {
    const p = pointAt(c, u)
    if (pickStroke(game().doc, p, 0.02, true)?.stroke.kind !== 'cut') click(p)
  }
}

function buildZone(zone: Zone) {
  const shift = orientBoard(zone)
  const { loop, pipes } = zoneLoop(zone)
  const start = add(pointAt(loop[0], 0), shift)
  selectTool('pencil')
  setPencilMode('aux')
  click(start)
  let from = start
  for (const [i, c] of loop.entries()) {
    const [a, b] = [pointAt(c, 0), pointAt(c, 1)]
    const to = i === loop.length - 1 ? start : carry(a, b, from)
    if (c.t === 'line') {
      alignRuler(from, to)
      ruleLine(from, to, 'cut')
    } else copyArc(c, from)
    from = to
  }
  for (const pipe of pipes) {
    const center = findCenter(pipe)
    const corner = loop.map((c) => pointAt(c, 0)).reduce((a, b) => (dist(b, center) < dist(a, center) ? b : a))
    const placed = carry(corner, center, add(corner, shift))
    openCompass(center, pointAt(pipe, 0.1))
    moveCompass(placed)
    drawFullCircle()
    assignCut({ ...pipe, c: placed })
  }

  beginCut()
  expect(game().faces, '裁切線應能分割材料').not.toBeNull()
  toggleFace(add(insidePoint(zone), shift))
  confirmCut()
  const piece = game().doc.pieces.find((p) => p.board === zone.board)!
  const grab = toWorld(piece.pose, insidePoint({ board: 0, region: piece.region }))
  putToolsAway()
  // 靠近即可，最後由角對角吸附就位
  dragTo(grab, sub(grab, add(shift, vec(0.02, -0.015))))
}

function copyArc(arc: Arc, from: Vec) {
  const center = findCenter(arc)
  const placed = carry(pointAt(arc, 0), center, from)
  openCompass(placed, from)
  drawFullCircle()
  assignCut({ ...arc, c: placed })
}

function insidePoint({ region }: Zone): Vec {
  const border = edges(region)
  const { min, max } = bounds(region.flat())
  let best = min
  let bestD = 0
  for (let x = min.x; x < max.x; x += 0.3) {
    for (let y = min.y; y < max.y; y += 0.3) {
      const p = vec(x, y)
      const d = boundaryDistance(border, p)
      if (d > bestD && contains(region, p)) [best, bestD] = [p, d]
    }
  }
  return best
}

export function solve() {
  zoomIn()
  game().level.zones.forEach(buildZone)
  submit()
  return game().outcome!
}
