/** 只透過指標事件遊玩的虛擬工匠；不直接改動遊戲狀態中的幾何資料。 */
import { expect } from 'vitest'
import { pointAt, transform, type Arc, type Curve } from '../../src/geometry/primitives'
import { boundaryDistance, bounds, contains, corners, edges, transformRegion } from '../../src/geometry/region'
import { add, angleOf, dist, lerp, polar, sub, toLocal, toWorld, vec, wrapAngle, type Vec } from '../../src/geometry/vec'
import { drawFullCircle, penHandle, pointerDown, pointerMove, pointerUp, rotateHandle } from '../../src/game/controller'
import { beginCut, confirmCut, finishMerge, selectTool, setCompassMode, setPencilMode, setViewport, submit, toggleFace, useGame, zoomAt } from '../../src/game/store'
import type { Zone } from '../../src/level/types'
import { compassTip } from '../../src/tools/compass'
import { pickStroke } from '../../src/tools/drawing'
import { edgePoint, RULER_LENGTH } from '../../src/tools/ruler'

export const game = useGame.getState

/** 交點密集處可能吸附到緊鄰的交點；遠小於 S 級容許的 0.12 公分，最終仍以評分把關。 */
const SNAP_SLIP = 0.01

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
  const { view, viewport } = game()
  useGame.setState({ view: { ...view, x: -viewport.w / 2 / view.zoom, y: -viewport.h / 2 / view.zoom } })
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
  dragTo(game().compass.needle, needle)
  expect(dist(game().compass.needle, needle), `針腳應落在指定點 ${JSON.stringify([needle, game().compass.needle])}`).toBeLessThan(SNAP_SLIP)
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
  const pen = penHandle(compass, game().view.zoom)
  const at = (i: number) => add(compass.needle, polar(compass.angle + (angle * i) / steps, dist(pen, compass.needle)))
  dragTo(pen, ...Array.from({ length: steps }, (_, i) => at(i + 1)))
}

/** 複製向量 from→to 到 origin，並留下可吸附的弧線端點。 */
function carry(from: Vec, to: Vec, origin: Vec): Vec {
  openCompass(from, to)
  moveCompass(origin)
  const tip = compassTip(game().compass)
  expect(dist(tip, add(origin, sub(to, from))), '圓規應複製向量（作圖求得的圓心容許微小誤差）').toBeLessThan(SNAP_SLIP * 2)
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

/** 將木條轉到與放樣圖平行，回傳「放樣圖 → 木條」的平移量；遠端與兩側長邊對齊。 */
function orientBoard(zone: Zone): Vec {
  putToolsAway()
  const piece = () => game().doc.pieces.find((p) => p.board === zone.board)!
  click(piece().pose.pos)
  const own = edges(zone.region)
  const turns = game().level.outline.filter((c) => boundaryDistance(own, pointAt(c, 0.5)) < 1e-4).map((c) => {
    if (c.t !== 'line') throw new Error('外框應為直線')
    return wrapAngle((angleOf(sub(c.b, c.a)) - piece().pose.rot) * 2) / 2
  })
  const turn = turns.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a))
  if (Math.abs(turn) > 1e-9) {
    const handle = rotateHandle(piece(), game().view.zoom)
    const pivot = piece().pose.pos
    dragTo(handle, ...[0.5, 1].map((k) => add(pivot, polar(angleOf(sub(handle, pivot)) + turn * k, dist(handle, pivot)))))
  }
  const { pose, region } = piece()
  const frame = { pos: vec(0, 0), rot: pose.rot }
  const need = bounds(zone.region.flat().map((p) => toLocal(frame, p)))
  const have = bounds(region.flat())
  return add(pose.pos, toWorld(frame, sub(have.max, need.max)))
}

function assignCut(c: Curve) {
  selectTool('hand')
  for (let u = 0.01; u < 1; u += 0.02) {
    const p = pointAt(c, u)
    if (pickStroke(game().doc, p, 0.02, true)?.stroke.kind !== 'cut') click(p)
  }
}

function buildZone(zone: Zone) {
  const { level } = game()
  const shift = orientBoard(zone)
  const start = pointAt(zone.cut[0], 0)
  const plank = edges(game().doc.pieces.find((p) => p.board === zone.board)!.region)
  const { pose } = game().doc.pieces.find((p) => p.board === zone.board)!
  const onEdge = (p: Vec) => boundaryDistance(plank, toLocal(pose, p)) < 1e-4
  // 從木條現成的角出發，把接合線逐段搬過去
  const corner = level.vertices
    .filter((v) => dist(v, start) > 0.5 && boundaryDistance(edges(zone.region), v) < 1e-4 && corners(transformRegion(game().doc.pieces.find((p) => p.board === zone.board)!.region, pose)).some((c) => dist(c, add(v, shift)) < 1e-4))
    .reduce((a, b) => (dist(b, start) < dist(a, start) ? b : a))
  let from = carry(corner, start, add(corner, shift))
  for (const c of zone.cut) {
    const to = carry(pointAt(c, 0), pointAt(c, 1), from)
    if (c.t === 'arc') copyArc(c, from)
    else if (![0, 0.5, 1].every((u) => onEdge(lerp(from, to, u)))) {
      alignRuler(from, to)
      ruleLine(from, to, 'cut')
    }
    from = to
  }

  beginCut()
  expect(game().faces, '裁切線應能分割材料').not.toBeNull()
  toggleFace(add(insidePoint(zone), shift))
  confirmCut()
}

function dragHome(zone: Zone) {
  const piece = game().doc.pieces.find((p) => p.board === zone.board)!
  const held = insidePoint(piece)
  putToolsAway()
  // 靠近即可，最後由角對角吸附就位
  dragTo(toWorld(piece.pose, held), add(toWorld(game().level.boards[zone.board].home, held), vec(0.02, -0.015)))
}

function copyArc(arc: Arc, from: Vec) {
  const center = findCenter(arc)
  const placed = carry(pointAt(arc, 0), center, from)
  openCompass(placed, from)
  drawFullCircle()
  assignCut({ ...arc, c: placed })
}

function insidePoint({ region }: Pick<Zone, 'region'>): Vec {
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

/** by：先自行拖到中間，或切完直接提交。 */
export function solve(by: 'drag' | 'merge' = 'drag') {
  zoomIn()
  game().level.zones.forEach(buildZone)
  if (by === 'drag') game().level.zones.forEach(dragHome)
  submit()
  finishMerge()
  return game().outcome!
}
