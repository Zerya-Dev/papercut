import type { Level } from "../model/signal.ts"
import { h, svg } from "./dom.ts"

const TOP = 0.14
const BOTTOM = 0.86

/** The ticks from `from` on, `ticks` of them. */
export interface Span {
  from: number
  ticks: number
}

/** One line of the analyser. Each tick is a column, and the line shows the state at the end of it. */
export function lane(line: readonly Level[], { from, ticks }: Span, className: string): SVGPathElement {
  const y = (level: number) => BOTTOM - level * (BOTTOM - TOP)
  const start = line.findLast(({ tick }) => tick <= from) ?? line[0]
  const steps = line.filter(({ tick }) => tick > from && tick < from + ticks).map(({ tick, level }) => `H${tick}V${y(level)}`).join("")
  return svg("path", { class: className, d: `M${from} ${y(start?.level ?? 0)}${steps}H${from + ticks}`, "vector-effect": "non-scaling-stroke" })
}

export function laneBox({ from, ticks }: Span, wrong: readonly [number, number][], ...paths: SVGPathElement[]): SVGSVGElement {
  return svg("svg", { class: "lane", viewBox: `${from} 0 ${ticks} 1`, preserveAspectRatio: "none", "aria-hidden": "true" },
    wrong.map(([start, end]) => svg("rect", { class: "wrong", x: start, y: 0, width: end - start, height: 1 })), paths)
}

const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
const MOST_NUMBERS = 16

export function axis({ from, ticks }: Span): HTMLElement {
  const every = STEPS.find((step) => ticks / step <= MOST_NUMBERS) ?? 10_000
  const first = Math.ceil(from / every) * every
  const numbers = Array.from({ length: Math.ceil((from + ticks - first) / every) }, (_, index) => first + index * every)
  return h("div", { class: "axis", "aria-hidden": "true" },
    numbers.map((tick) => h("span", { style: `left: ${((tick - from + 0.5) / ticks) * 100}%` }, tick)))
}

/** Calls back with the tick under the pointer, also while dragging. */
export function scrub(track: HTMLElement, span: () => Span, seek: (tick: number) => void) {
  const at = (event: PointerEvent) => {
    const { left, width } = track.getBoundingClientRect()
    const { from, ticks } = span()
    seek(from + Math.min(ticks - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * ticks))))
  }
  track.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return
    track.setPointerCapture(event.pointerId)
    at(event)
  })
  track.addEventListener("pointermove", (event) => {
    if (track.hasPointerCapture(event.pointerId)) at(event)
  })
}
