import { cursorAt, pointerCancel, pointerDown, pointerMove, pointerUp } from '../game/controller'
import { panBy, useGame, zoomAt } from '../game/store'
import { vec, type Vec } from '../geometry/vec'
import type { Renderer } from './renderer'

/** 將瀏覽器指標事件換算為世界座標；雙指為縮放與平移。 */
export function attachInput(canvas: HTMLCanvasElement, renderer: Renderer): () => void {
  const active = new Map<number, Vec>()
  let panning = false
  let spaceHeld = false
  /** 雙指操作後，需全部放開才恢復單指作圖。 */
  let gesture = false

  const screen = (e: MouseEvent): Vec => {
    const box = canvas.getBoundingClientRect()
    return vec(e.clientX - box.left, e.clientY - box.top)
  }
  const toWorld = (p: Vec): Vec => {
    const { view } = useGame.getState()
    return vec(view.x + p.x / view.zoom, view.y + p.y / view.zoom)
  }

  const down = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId)
    active.set(e.pointerId, screen(e))
    if (active.size === 2) {
      pointerCancel()
      gesture = true
    } else if (e.button === 1 || e.button === 2 || spaceHeld) panning = true
    else if (!gesture) pointerDown(toWorld(screen(e)), { shift: e.shiftKey, touch: e.pointerType === 'touch' })
  }

  const move = (e: PointerEvent) => {
    const now = screen(e)
    const before = active.get(e.pointerId)
    if (e.pointerType !== 'touch' || before) renderer.setPointer(toWorld(now))
    if (before) active.set(e.pointerId, now)
    const delta = before ? vec(now.x - before.x, now.y - before.y) : vec(0, 0)
    if (gesture) {
      if (before && active.size === 2) pinch(e.pointerId, before, now)
    } else if (panning) panBy(delta.x, delta.y)
    else pointerMove(toWorld(now), delta, { shift: e.shiftKey })
    canvas.style.cursor = panning ? 'grabbing' : cursorAt(toWorld(now))
  }

  const pinch = (id: number, before: Vec, now: Vec) => {
    const other = [...active].find(([k]) => k !== id)![1]
    const span = (p: Vec) => Math.hypot(p.x - other.x, p.y - other.y) || 1
    zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, span(now) / span(before))
    panBy((now.x - before.x) / 2, (now.y - before.y) / 2)
  }

  const up = (e: PointerEvent) => {
    if (!active.delete(e.pointerId)) return
    if (e.type === 'pointercancel') pointerCancel()
    else if (!gesture && !panning) pointerUp(toWorld(screen(e)))
    if (e.pointerType === 'touch') renderer.setPointer(null)
    if (active.size === 0) {
      gesture = false
      panning = false
    }
  }

  const leave = () => renderer.setPointer(null)
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    const p = screen(e)
    zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))
  }
  const noMenu = (e: Event) => e.preventDefault()
  const key = (e: KeyboardEvent) => {
    if (e.code === 'Space' && e.target === document.body) {
      spaceHeld = e.type === 'keydown'
      e.preventDefault()
    }
  }

  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('pointerleave', leave)
  canvas.addEventListener('wheel', wheel, { passive: false })
  canvas.addEventListener('contextmenu', noMenu)
  addEventListener('keydown', key)
  addEventListener('keyup', key)
  return () => {
    canvas.removeEventListener('pointerdown', down)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('pointerup', up)
    canvas.removeEventListener('pointercancel', up)
    canvas.removeEventListener('pointerleave', leave)
    canvas.removeEventListener('wheel', wheel)
    canvas.removeEventListener('contextmenu', noMenu)
    removeEventListener('keydown', key)
    removeEventListener('keyup', key)
  }
}
