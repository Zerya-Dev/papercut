import type { SceneActions } from "../actions.ts"
import type { Opened } from "../model/opened.ts"
import { isWhole, moved, type Range, wholeOf, ZOOM, zoomed, zoomedAround } from "../model/range.ts"
import { oncePerFrame } from "../frames.ts"
import { type Store, stepsShown } from "../state.ts"
import { h, render } from "./dom.ts"
import { icon } from "./words.ts"

const WHEEL = 0.0015
const CLICK_DISTANCE = 4
const EDGE = 7
const NARROWEST_WINDOW = 18
/** Closer together, the marks of the bar could not be told apart. */
const PLACES = 250

/** The wheel zooms at the pointer, sideways or with Shift it moves. Dragging the numbers moves too. */
export function rangeInput(track: HTMLElement, numbers: HTMLElement, store: Store, actions: SceneActions, zooms: (event: WheelEvent) => boolean) {
  const place = (event: MouseEvent) => {
    const { left, width } = track.getBoundingClientRect()
    return (event.clientX - left) / width
  }
  let turned = 0
  const zoom = oncePerFrame((at: number) => {
    const { opened, range } = store.state
    if (opened) actions.showRange(zoomed(range, Math.exp(turned * WHEEL), range.from + at * range.ticks, opened.lastTick))
    turned = 0
  })
  /** How far to move, in ticks. A small turn of the wheel leaves a part of one. */
  let rest = 0
  const slide = oncePerFrame<void>(() => {
    const { opened, range } = store.state
    const whole = Math.trunc(rest)
    rest -= whole
    if (opened && whole !== 0) actions.showRange(moved(range, whole, opened.lastTick))
  })
  const show = oncePerFrame(actions.showRange)
  track.addEventListener("wheel", (event) => {
    const { opened, range } = store.state
    if (!opened) return
    const isSideways = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)
    if (!isSideways && !zooms(event)) return
    event.preventDefault()
    if (!isSideways) {
      turned += event.deltaY
      return zoom.ask(place(event))
    }
    rest += ((event.deltaX || event.deltaY) / track.clientWidth) * range.ticks
    slide.ask()
  }, { passive: false })

  let drag: { x: number; range: Range; hasMoved: boolean } | undefined
  numbers.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return
    event.stopPropagation()
    numbers.setPointerCapture(event.pointerId)
    drag = { x: event.clientX, range: store.state.range, hasMoved: false }
  })
  numbers.addEventListener("pointermove", (event) => {
    const { opened } = store.state
    if (!drag || !opened) return
    event.stopPropagation()
    const way = event.clientX - drag.x
    drag.hasMoved ||= Math.abs(way) >= CLICK_DISTANCE
    if (drag.hasMoved) show.ask(moved(drag.range, (-way / track.clientWidth) * drag.range.ticks, opened.lastTick))
  })
  numbers.addEventListener("pointerup", (event) => {
    const { range } = store.state
    // The track takes a click as the choice of a tick.
    if (drag?.hasMoved) event.stopPropagation()
    else if (drag) actions.seek(range.from + Math.min(range.ticks - 1, Math.max(0, Math.floor(place(event) * range.ticks))))
    drag = undefined
  })
  numbers.addEventListener("pointercancel", () => (drag = undefined))
}

export function rangeButtons(store: Store, actions: SceneActions): HTMLElement {
  const bar = h("div", { class: "buttons", role: "group", "aria-label": "Zoom the timeline" })
  const zoom = (factor: number) => {
    const { opened, range, tick } = store.state
    if (opened) actions.showRange(zoomedAround(range, factor, tick, opened.lastTick))
  }
  const button = (key: string, label: string, name: Parameters<typeof icon>[0], enabled: boolean, onclick: () => void) =>
    h("button", { "data-key": key, title: label, "aria-label": label, disabled: !enabled, onclick }, icon(name))
  store.listen(({ opened, range }, changed) => {
    if (!opened || !changed("opened", "range")) return
    const whole = isWhole(range, opened.lastTick)
    render(bar,
      button("farther", "Show more ticks (})", "farther", !whole, () => zoom(ZOOM)),
      button("closer", "Show fewer ticks ({)", "closer", zoomed(range, 1 / ZOOM, range.from, opened.lastTick).ticks < range.ticks, () => zoom(1 / ZOOM)),
      button("whole", "Show the whole run (0)", "whole", !whole, () => store.state.opened && actions.showRange(wholeOf(store.state.opened.lastTick))))
  })
  return bar
}

/** The whole run as a thin bar, with a window on what the timeline shows. */
export function rangeBar(store: Store, actions: SceneActions): HTMLElement {
  const marks = h("div", {})
  const head = h("i", { class: "head" })
  const window = h("div", { class: "window" })
  const bar = h("div", { class: "range-bar", "aria-hidden": "true", title: "Drag to move the timeline, drag an end to zoom" }, marks, head, window)

  const show = oncePerFrame(actions.showRange)
  let grip: { x: number; range: Range; part: "start" | "middle" | "end" } | undefined
  const tickAt = (x: number, { lastTick }: Opened) => {
    const { left, width } = bar.getBoundingClientRect()
    return ((x - left) / width) * (lastTick + 1)
  }
  const partAt = (x: number): "start" | "middle" | "end" | undefined => {
    const { left, right } = window.getBoundingClientRect()
    if (x < left - EDGE || x > right + EDGE) return undefined
    if (x > right - EDGE) return "end"
    return x < left + EDGE ? "start" : "middle"
  }
  bar.addEventListener("pointerdown", (event) => {
    const { opened, range } = store.state
    if (!opened || event.button !== 0) return
    bar.setPointerCapture(event.pointerId)
    event.preventDefault()
    const part = partAt(event.clientX)
    if (!part) actions.showRange(moved(range, tickAt(event.clientX, opened) - range.from - range.ticks / 2, opened.lastTick))
    grip = { x: event.clientX, range: store.state.range, part: part ?? "middle" }
  })
  bar.addEventListener("pointermove", (event) => {
    const { opened } = store.state
    if (!opened) return
    if (!grip) return void (bar.dataset.part = partAt(event.clientX) ?? "")
    const { range: { from, ticks }, part } = grip
    const by = tickAt(event.clientX, opened) - tickAt(grip.x, opened)
    if (part === "middle") return show.ask(moved({ from, ticks }, by, opened.lastTick))
    const factor = Math.max(1, part === "end" ? ticks + by : ticks - by) / ticks
    show.ask(zoomed({ from, ticks }, factor, part === "end" ? from : from + ticks, opened.lastTick))
  })
  for (const end of ["pointerup", "pointercancel"] as const) bar.addEventListener(end, () => (grip = undefined))

  store.listen((state, changed) => {
    const { opened, range, tick } = state
    if (!opened) return
    const all = opened.lastTick + 1
    const share = (ticks: number) => `${(ticks / all) * 100}%`
    if (changed("opened", "beside", "name")) {
      const places = new Map<number, string>()
      for (const { tick, state: result, kind } of stepsShown(state)) {
        const place = Math.floor((tick / all) * PLACES)
        if (result === "fail") places.set(place, "fail")
        else if (kind !== "time" && !places.has(place)) places.set(place, "something")
      }
      marks.replaceChildren(...[...places].map(([place, kind]) => h("i", { class: kind, style: `left: ${((place + 0.5) / PLACES) * 100}%` })))
    }
    if (changed("opened", "tick")) head.style.left = share(tick + 0.5)
    if (changed("opened", "range")) {
      window.style.left = `min(${share(range.from)}, 100% - ${NARROWEST_WINDOW}px)`
      window.style.width = `max(${share(range.ticks)}, ${NARROWEST_WINDOW}px)`
      bar.classList.toggle("whole", isWhole(range, opened.lastTick))
    }
  })
  return bar
}
