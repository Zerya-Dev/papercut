import type { SceneActions } from "../actions.ts"
import type { Opened } from "../model/opened.ts"
import { comparedChanges, partingTick, type Step } from "../model/steps.ts"
import { Pictures, stagesOf } from "../model/pictures.ts"
import { holds } from "../model/range.ts"
import { worldAt } from "../model/world.ts"
import type { Rgb } from "../scene/faces.ts"
import { Film } from "../scene/film.ts"
import type { Looks } from "../scene/looks.ts"
import { Idle, oncePerFrame } from "../frames.ts"
import { type AppState, type Store, stepsShown } from "../state.ts"
import { transport } from "./analyser.ts"
import { h, render } from "./dom.ts"
import { border } from "./border.ts"
import { axis } from "./lanes.ts"
import { rangeBar, rangeButtons, rangeInput } from "./range.ts"
import { boundsOf, followed } from "../model/follow.ts"
import { timelinesOf } from "./scene.ts"
import { kindIcon, STEP_WORDS } from "./steps.ts"

const WIDTH = 1.5
const [ONE_STRIP, TWO_STRIPS] = [58, 44]
const [LOWEST_STRIP, HIGHEST_STRIP] = [28, 200]

interface Frame {
  element: HTMLElement
  canvas: HTMLCanvasElement
}

interface Row {
  of: Opened
  /** The ticks that are worth a picture. */
  ticks: number[]
  pictures: Pictures<Frame>
  element: HTMLElement
}

export interface Tape {
  element: HTMLElement
  setLooks(looks: Looks): void
  themeChanged(): void
}

/** The whole run at a glance: pictures of each stage, what was done, and every check. */
export function tapeView(store: Store, actions: SceneActions, drawing?: HTMLElement): Tape {
  const film = new Film()
  const strips = h("div", { class: "strips" })
  const run = h("div", { class: "tape-run" })
  const numbers = h("div", { class: "tape-axis" })
  const heldMark = h("div", { class: "held", hidden: true })
  const head = h("div", { class: "playhead" })
  const track = h("div", { class: "tape-track", role: "slider", tabindex: 0, "aria-label": "Tick", "aria-valuemin": 0 }, numbers, strips, h("div", { class: "tape-marks" }), h("div", { class: "tape-layer" }, run), head, heldMark)
  const element: HTMLElement = h("section", { class: "tape", "aria-label": "Course of the test" },
    h("div", { class: "tape-top" }, transport(store, actions), rangeButtons(store, actions), drawing), track, rangeBar(store, actions))
  rangeInput(track, numbers, store, actions, () => true)

  // ---- Moving over it shows a moment, a click holds it

  let held: { tick: number; step: string | undefined } | undefined
  const hold = (next: typeof held) => {
    held = next
    placeHeld()
  }
  const placeHeld = () => {
    const { range } = store.state
    heldMark.hidden = !held || !holds(range, held.tick)
    if (held) heldMark.style.setProperty("--tick", String(held.tick - range.from))
  }
  const tickAt = (x: number) => {
    const { left, width } = track.getBoundingClientRect()
    const span = store.state.range
    return span.from + Math.min(span.ticks - 1, Math.max(0, Math.floor(((x - left) / width) * span.ticks)))
  }
  const look = oncePerFrame((x: number) => {
    const { tick, step } = store.state
    const next = tickAt(x)
    if (!held) hold({ tick, step })
    if (next !== tick) actions.seek(next)
  })
  track.addEventListener("pointermove", (event) => {
    if (track.hasPointerCapture(event.pointerId) || (event.pointerType === "mouse" && !store.state.playing)) look.ask(event.clientX)
  })
  track.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return
    look.drop()
    track.setPointerCapture(event.pointerId)
    const id = (event.target as Element).closest<HTMLElement>("[data-step]")?.dataset.step
    const step = stepsShown(store.state).find((each) => each.id === id)
    if (step) actions.openStep(step)
    else actions.seek(tickAt(event.clientX))
    const { tick, step: chosen } = store.state
    hold({ tick, step: chosen })
  })
  track.addEventListener("pointerup", () => {
    look.flush()
    const { tick, step } = store.state
    hold({ tick, step })
  })
  track.addEventListener("pointerleave", () => {
    look.drop()
    // The held tick may be out of sight by now, and the timeline stays where the person moved it.
    if (held) store.set({ ...held, range: { ...store.state.range } })
    hold(undefined)
  })

  // ---- Pictures

  let rows: Row[] = []
  const idle = new Idle()
  const rowOf = (of: Opened): Row => {
    const old = rows.find((row) => row.of === of)
    if (old) return old
    const timelines = timelinesOf(of)
    const bounds = boundsOf(timelines)
    const follow = followed(timelines)
    const wrongAt = (tick: number) => (of.expected ? comparedChanges(of.actual, of.expected, tick).filter(({ equal }) => !equal).map(({ key }) => key) : [])
    const pictures = new Pictures<Frame>((tick, like) => {
      const canvas = h("canvas", like && { width: like.canvas.width, height: like.canvas.height })
      if (like) canvas.getContext("2d")!.drawImage(like.canvas, 0, 0)
      return { canvas, element: h("div", { class: wrongAt(tick).length > 0 ? "frame wrong" : "frame" }, canvas) }
    }, ({ canvas }, tick, height) => {
      Object.assign(canvas, { width: Math.round(height * WIDTH * devicePixelRatio), height: Math.round(height * devicePixelRatio) })
      film.paint(canvas, worldAt(of.actual, tick), tick, follow?.(tick) ?? bounds, wrongAt(tick), colors())
    })
    return { of, ticks: pictureTicks(of), pictures, element: h("div", { class: "strip" }) }
  }
  const colors = () => {
    const style = getComputedStyle(element)
    const colour = (variable: string): Rgb => (style.getPropertyValue(variable).match(/[\d.]+/g)?.map((part) => Number(part) / 255) ?? [0, 0, 0]) as Rgb
    return { ground: colour("--scene"), wrong: colour("--mark-differs") }
  }
  const stripHeight = () => Number.parseFloat(element.style.getPropertyValue("--strip")) || (store.state.beside ? TWO_STRIPS : ONE_STRIP)
  let trackWidth = 0
  const drawStrips = (isUrgent = false) => {
    if (trackWidth === 0) return
    const height = stripHeight()
    const width = height * WIDTH
    const work = rows.flatMap(({ of, ticks, pictures, element: strip }) => {
      const stages = stagesOf(ticks, of.difference?.tick, store.state.range, trackWidth, width)
      const frames = stages.map(({ tick, left, room }) => {
        const { element: frame, canvas } = pictures.at(tick)
        frame.style.cssText = `left: ${left}px; width: ${room}px`
        // The middle of a picture says more than its left edge.
        canvas.style.cssText = `width: ${width}px; height: ${height}px; margin-left: ${Math.min(0, (room - width) / 2)}px`
        return frame
      })
      strip.style.height = `${height}px`
      const inSight = new Set<Element>(frames)
      for (const old of strip.querySelectorAll(".frame")) if (!inSight.has(old)) old.remove()
      for (const frame of frames) if (!frame.parentElement) strip.prepend(frame)
      return pictures.missing(stages.map(({ tick }) => tick), height)
    })
    idle.start(work, isUrgent)
  }
  const forget = () => {
    for (const { pictures } of rows) pictures.outdate()
    drawStrips(true)
  }
  const setRows = ({ opened, beside, name }: AppState) => {
    const shown = [...(opened ? [{ of: opened, label: beside && name }] : []), ...(beside ? [{ of: beside.opened, label: beside.name }] : [])]
    rows = shown.map(({ of, label }) => {
      const row = rowOf(of)
      row.element.querySelector(".strip-name")?.remove()
      if (label !== undefined) row.element.append(h("span", { class: "strip-name" }, label))
      return row
    })
    strips.replaceChildren(...rows.map((row) => row.element))
  }
  new ResizeObserver(() => {
    trackWidth = track.clientWidth
    drawStrips()
  }).observe(track)

  element.append(border({
    label: "Height of the pictures", name: "strip", line: "lying", area: strips, edge: "end", root: element,
    size: stripHeight, least: LOWEST_STRIP, most: () => HIGHEST_STRIP, parts: () => (store.state.beside ? 2 : 1), resized: () => drawStrips(),
  }))

  store.listen((state, changed) => {
    const { opened, beside, tick, step, range } = state
    if (!opened) return
    const isNew = changed("opened", "beside", "name")
    if (changed("opened")) hold(undefined)
    if (isNew) setRows(state)
    if (isNew || changed("range")) {
      // Not on the track, or every picture and mark in it gets a new style.
      for (const line of [head, heldMark]) line.style.setProperty("--ticks", String(range.ticks))
      run.style.left = `${(-range.from / range.ticks) * 100}%`
      run.style.width = `${((opened.lastTick + 1) / range.ticks) * 100}%`
      track.setAttribute("aria-valuemax", String(opened.lastTick))
      render(numbers, axis(range))
      drawStrips(isNew)
      placeHeld()
    }
    if (isNew || changed("step")) render(run, stepMarks(opened, stepsShown(state), beside?.opened, step))
    head.hidden = !holds(range, tick)
    head.style.setProperty("--tick", String(tick - range.from))
    track.setAttribute("aria-valuenow", String(tick))
  })

  return {
    element,
    setLooks(looks) {
      film.setLooks(looks)
      forget()
    },
    themeChanged: forget,
  }
}

function pictureTicks({ actual, expected, lastTick, run }: Opened): number[] {
  const start = Math.min(1, lastTick)
  return [...new Set([start, ...actual.changeTicks, ...(expected?.changeTicks ?? [])])]
    .filter((tick) => tick >= start && tick <= Math.max(1, run.lastTick)).sort((a, b) => a - b)
}

/** All marks of the run, so that the zoom only has to stretch what holds them. */
function stepMarks({ actual, lastTick }: Opened, steps: readonly Step[], beside: Opened | undefined, chosen: string | undefined): Node[] {
  const visible = steps.filter(({ kind, state }) => state !== "not-reached" || kind === "end")
  const share = (tick: number) => `left: ${(tick / (lastTick + 1)) * 100}%`
  const place = (tick: number) => share(tick + 0.5)
  const words = (group: Step[]) => group.map(({ tick, title, state, server }) => `Tick ${tick}: ${title}, ${STEP_WORDS[state]}${server === undefined ? "" : ` on ${server}`}`).join("\n")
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
    ...(parting !== undefined
      ? [h("span", { class: "parts", style: share(parting), title: "The two servers differ from here on" })] : []),
  ]
}
