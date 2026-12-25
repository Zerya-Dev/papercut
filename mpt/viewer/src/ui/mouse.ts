import type { Camera } from "../scene/camera.ts"

const TURN = 0.008
const CLICK_DISTANCE = 4

interface Reactions {
  redraw(): void
  /** Somebody moved the camera. `isPan` is a move to the side. */
  moved(isPan: boolean): void
  click(event: PointerEvent): void
  /** Nothing when the pointer left or drags. */
  hover(event: PointerEvent | undefined): void
}

/** Dragging turns the camera, with Shift or the right button it moves, and the wheel zooms. Not while it flies. */
export function mouse(canvas: HTMLCanvasElement, camera: Camera, { redraw, moved, click, hover }: Reactions) {
  let drag: { x: number; y: number; moved: number } | undefined
  canvas.addEventListener("contextmenu", (event) => event.preventDefault())
  canvas.addEventListener("pointerdown", (event) => {
    if (camera.isFlying) return
    canvas.setPointerCapture(event.pointerId)
    drag = { x: event.clientX, y: event.clientY, moved: 0 }
    hover(undefined)
  })
  canvas.addEventListener("pointermove", (event) => {
    if (camera.isFlying) return
    if (!drag) return hover(event)
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y]
    drag = { x: event.clientX, y: event.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) }
    const isPan = event.buttons === 2 || event.shiftKey
    moved(isPan)
    if (isPan) camera.pan(-dx / canvas.clientHeight, dy / canvas.clientHeight)
    else camera.turn(-dx * TURN, dy * TURN)
    redraw()
  })
  canvas.addEventListener("pointerup", (event) => {
    if (drag && drag.moved < CLICK_DISTANCE && event.button === 0) click(event)
    drag = undefined
  })
  canvas.addEventListener("pointercancel", () => (drag = undefined))
  canvas.addEventListener("pointerleave", () => hover(undefined))
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault()
    if (camera.isFlying) return
    moved(false)
    camera.zoom(Math.exp(event.deltaY * 0.0012))
    redraw()
  }, { passive: false })
}

/** The ray under the pointer. */
export function rayAt(canvas: HTMLCanvasElement, camera: Camera, event: PointerEvent): ArrayLike<number> {
  const { left, top, width, height } = canvas.getBoundingClientRect()
  return camera.ray(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2, width / Math.max(height, 1))
}

/** Beside the pointer, but not over the edge on the right. */
export function placeTip(tip: HTMLElement, canvas: HTMLCanvasElement, event: PointerEvent) {
  const { left, top, width } = canvas.getBoundingClientRect()
  tip.style.left = `${Math.min(event.clientX - left + 14, width - tip.offsetWidth - 8)}px`
  tip.style.top = `${event.clientY - top + 18}px`
}
