import type { SceneActions } from "../actions.ts"
import type { Opened } from "../model/opened.ts"
import { comparedChanges, partingTick, type Step } from "../model/steps.ts"
import { windowFrom, windowWidth, worldAt } from "../model/world.ts"
import type { Rgb } from "../scene/faces.ts"
import { Film } from "../scene/film.ts"
import type { Looks } from "../scene/looks.ts"
import type { Store } from "../state.ts"
import { transport } from "./analyser.ts"
import { h, render } from "./dom.ts"
import { axis, type Span } from "./lanes.ts"
import { boundsOf, followed } from "../model/follow.ts"
import { timelinesOf } from "./scene.ts"
import { kindIcon, STEP_WORDS } from "./steps.ts"

const WIDTH = 1.5
const NARROWEST = 34
const GAP = 2
const PAINT_MS = 6
const [ONE_STRIP, TWO_STRIPS] = [58, 44]

export interface Tape {
  element: HTMLElement
  setLooks(looks: Looks): void
  themeChanged(): void
}

/** The whole run at a glance: pictures of each stage, what was done, and every check. */
export function tapeView(store: Store, actions: SceneActions): Tape {
  const film = new Film()
  const strips = h("div", { class: "strips" })
  const marks = h("div", { class: "tape-marks" })
  const numbers = h("div", { class: "tape-axis" })
  const heldMark = h("div", { class: "held", hidden: true })
  const head = h("div", { class: "playhead" })
  const track = h("div", { class: "tape-track", role: "slider", tabindex: 0, "aria-label": "Tick", "aria-valuemin": 0 }, numbers, strips, marks, head, heldMark)
  const element = h("section", { class: "tape", "aria-label": "Course of the test" }, transport(store, actions), track)
  let span: Span = { from: 0, ticks: 1 }

  // ---- Moving over it shows a moment, a click holds it

  let held: { tick: number; step: string | undefined; before: number | undefined } | undefined
  const hold = (next: typeof held) => {
    held = next
    heldMark.hidden = !next
    if (next) heldMark.style.setProperty("--tick", String(next.tick - span.from))
  }
  const tickAt = (event: PointerEvent) => {
    const { left, width } = track.getBoundingClientRect()
    return span.from + Math.min(span.ticks - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * span.ticks)))
  }
  track.addEventListener("pointermove", (event) => {
    if (track.hasPointerCapture(event.pointerId)) return actions.seek(tickAt(event))
    if (event.pointerType !== "mouse" || store.state.playing) return
    const { tick, step, before } = store.state
    if (!held) hold({ tick, step, before })
    if (tickAt(event) !== tick) actions.seek(tickAt(event))
  })
  track.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return
    track.setPointerCapture(event.pointerId)
    const id = (event.target as Element).closest<HTMLElement>("[data-step]")?.dataset.step
    const step = store.state.opened?.steps.find((each) => each.id === id)
    if (step) actions.openStep(step)
    else actions.seek(tickAt(event))
    const { tick, step: chosen, before } = store.state
    hold({ tick, step: chosen, before })
  })
  track.addEventListener("pointerup", () => {
    const { tick, step, before } = store.state
    hold({ tick, step, before })
  })
  track.addEventListener("pointerleave", () => {
    if (held) store.set(held)
    hold(undefined)
  })

  // ---- Pictures

  let painting = 0
  /** A large scene needs a while for all pictures, so they appear one after another and the page stays free. */
  const paintAll = (pictures: (() => void)[]) => {
    const end = performance.now() + PAINT_MS
    while (pictures.length > 0 && performance.now() < end) pictures.shift()!()
    if (pictures.length > 0) painting = requestAnimationFrame(() => paintAll(pictures))
  }
  const drawStrips = () => {
    cancelAnimationFrame(painting)
    painting = requestAnimationFrame(() => {
      const { opened, beside, name } = store.state
      if (!opened || track.clientWidth === 0) return
      const style = getComputedStyle(element)
      const colour = (variable: string): Rgb => (style.getPropertyValue(variable).match(/[\d.]+/g)?.map((part) => Number(part) / 255) ?? [0, 0, 0]) as Rgb
      const colors = { ground: colour("--scene"), wrong: colour("--mark-differs") }
      const height = beside ? TWO_STRIPS : ONE_STRIP
      const width = height * WIDTH
      const pictures: (() => void)[] = []
      const strip = (of: Opened, label: string | undefined) => {
        const timelines = timelinesOf(of)
        const bounds = boundsOf(timelines)
        const follow = followed(timelines)
        const frames = stages(of, span, track.clientWidth, width).map(({ tick, left, room }) => {
          const wrong = of.expected ? comparedChanges(of.actual, of.expected, tick).filter(({ equal }) => !equal).map(({ key }) => key) : []
          const picture = h("canvas", { width: Math.round(width * devicePixelRatio), height: Math.round(height * devicePixelRatio), style: `width: ${width}px; height: ${height}px` })
          pictures.push(() => film.paint(picture, worldAt(of.actual, tick), tick, follow?.(tick) ?? bounds, wrong, colors))
          return h("div", { class: wrong.length > 0 ? "frame wrong" : "frame", style: `left: ${left}px; width: ${room}px` }, picture)
        })
        return h("div", { class: "strip", style: `height: ${height}px` }, frames, label !== undefined && h("span", { class: "strip-name" }, label))
      }
      strips.replaceChildren(strip(opened, beside && name), ...(beside ? [strip(beside.opened, beside.name)] : []))
      paintAll(pictures)
    })
  }
  new ResizeObserver(drawStrips).observe(track)

  store.listen(({ opened, beside, tick, step }, changed) => {
    if (!opened) return
    const from = windowFrom(span.from, tick, opened.lastTick)
    const moved = from !== span.from
    if (changed("opened")) hold(undefined)
    if (changed("opened", "beside") || moved) {
      span = { from, ticks: windowWidth(opened.lastTick) }
      track.style.setProperty("--ticks", String(span.ticks))
      track.setAttribute("aria-valuemax", String(opened.lastTick))
      render(numbers, axis(span))
      drawStrips()
    }
    if (changed("opened", "beside", "step") || moved) render(marks, stepMarks(opened, beside?.opened, span, step))
    // Not on the track, or every picture and mark in it gets a new style with each tick.
    head.style.setProperty("--tick", String(tick - span.from))
    track.setAttribute("aria-valuenow", String(tick))
  })

  return {
    element,
    setLooks(looks) {
      film.setLooks(looks)
      drawStrips()
    },
    themeChanged: drawStrips,
  }
}

/** The ticks that get a picture, but none that the run did not reach. Where there is no room for all, the one with the first difference stays. */
function stages({ actual, expected, difference, lastTick, run }: Opened, { from, ticks }: Span, width: number, picture: number): { tick: number; left: number; room: number }[] {
  const start = Math.max(from, Math.min(1, lastTick))
  const changes = new Set([start, ...actual.changeTicks, ...(expected?.changeTicks ?? [])])
  const inside = [...changes].filter((tick) => tick >= start && tick < from + ticks && tick <= Math.max(1, run.lastTick)).sort((a, b) => a - b)
  const leftOf = (tick: number) => ((tick - from) / ticks) * width
  const chosen: number[] = []
  for (const tick of inside) {
    const last = chosen.at(-1)
    if (last === undefined || leftOf(tick) - leftOf(last) >= NARROWEST) chosen.push(tick)
    else if (tick === difference?.tick) chosen.splice(-1, 1, tick)
  }
  return chosen.map((tick, index) => {
    const left = leftOf(tick)
    const next = index + 1 < chosen.length ? leftOf(chosen[index + 1]!) - GAP : width
    return { tick, left, room: Math.min(picture, next - left) }
  })
}

function stepMarks({ steps, actual }: Opened, beside: Opened | undefined, { from, ticks }: Span, chosen: string | undefined): Node[] {
  const visible = steps.filter(({ tick, kind, state }) => tick >= from && tick < from + ticks && (state !== "not-reached" || kind === "end"))
  const place = (tick: number) => `left: ${((tick - from + 0.5) / ticks) * 100}%`
  const words = (group: Step[]) => group.map(({ tick, title, state }) => `Tick ${tick}: ${title}, ${STEP_WORDS[state]}`).join("\n")
  const isCheck = ({ kind }: Step) => kind === "check" || kind === "change" || kind === "end"
  const byTick = (group: Step[]) => [...Map.groupBy(group, ({ tick }) => tick)]
  const parting = beside && partingTick(actual, beside.actual)
  return [
    ...byTick(visible.filter((step) => !isCheck(step) && step.kind !== "time")).map(([tick, group]) => {
      const step = group.find(({ id }) => id === chosen) ?? group.at(-1)!
      return h("span", { class: "did", style: place(tick), title: words(group), "data-step": step.id }, kindIcon(step.kind))
    }),
    ...byTick(visible.filter(isCheck)).map(([tick, group]) => {
      const step = group.find(({ state }) => state === "fail") ?? group[0]!
      return h("span", { class: `point ${step.state}`, style: place(tick), title: words(group), "data-step": step.id })
    }),
    ...(parting !== undefined && parting >= from && parting < from + ticks
      ? [h("span", { class: "parts", style: `left: ${((parting - from) / ticks) * 100}%`, title: "The two servers differ from here on" })] : []),
  ]
}
