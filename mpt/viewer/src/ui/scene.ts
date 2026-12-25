import type { Pos } from "../../../src/protocol.ts"
import type { SceneActions } from "../actions.ts"
import { boundsOf, followed } from "../model/follow.ts"
import { effectTick, changesAt, differences, keyOf, stateAt, type Timeline, worldAt } from "../model/world.ts"
import type { Opened } from "../model/opened.ts"
import { type Bounds, Camera } from "../scene/camera.ts"
import type { Rgb } from "../scene/faces.ts"
import { Looks } from "../scene/looks.ts"
import { pick } from "../scene/pick.ts"
import { type Mark, SceneRenderer } from "../scene/renderer.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"

const TURN = 0.008
const KEY_TURN = 0.18
const MOST_LABELS = 14
const CLICK_DISTANCE = 4

export interface SceneView {
  element: HTMLElement
  camera: Camera
  setLooks(looks: Looks): void
  /** Colours come from the style sheet, so they have to be read again. */
  themeChanged(): void
  turn(yaw: number, pitch: number): void
  zoom(factor: number): void
  frame(): void
  redraw(): void
  /** The middle of what changes around this tick, in a scene that is long enough to follow it. */
  middle(tick: number): Pos | undefined
}

type MarkKind = "differs" | "changed" | "used" | "selected"
const MARK_WORDS: Record<MarkKind, string> = { differs: "Not as expected", changed: "Changed in this tick", used: "Used by the player", selected: "Selected" }

/** Several scenes that share a camera turn together. */
export function sceneView(store: Store, actions: SceneActions, camera = new Camera()): SceneView {
  const canvas = h("canvas", { "aria-label": "The scene in 3D. Drag to turn it, scroll to zoom, hold Shift and drag to move it.", role: "img" })
  const labels = h("div", { class: "axis-labels", "aria-hidden": "true" })
  const tip = h("div", { class: "tip", hidden: true })
  const legend = h("ul", { class: "legend", "aria-label": "Marked blocks" })
  const element = h("div", { class: "scene" }, canvas, labels, tip, legend)
  let bounds: Bounds = { min: [0, 0, 0], max: [1, 1, 1] }
  let marks: Mark[] = []
  let renderer: SceneRenderer
  try {
    renderer = new SceneRenderer(canvas, new Looks())
  } catch (error) {
    element.replaceChildren(h("p", { class: "note" }, (error as Error).message))
    return { element, camera, setLooks() {}, themeChanged() {}, turn() {}, zoom() {}, frame() {}, redraw() {}, middle: () => undefined }
  }

  let drawing = 0
  const drawSoon = () => {
    drawing ||= requestAnimationFrame(() => {
      drawing = 0
      draw()
    })
  }
  camera.viewers.add(drawSoon)
  const redraw = () => camera.viewers.forEach((viewer) => viewer())

  const aspect = () => canvas.clientWidth / Math.max(canvas.clientHeight, 1)
  const colour = (name: string): Rgb => {
    const [r = 0, g = 0, b = 0] = getComputedStyle(element).getPropertyValue(name).match(/[\d.]+/g)?.map((part) => Number(part) / 255) ?? []
    return [r, g, b]
  }

  function draw() {
    if (canvas.clientWidth === 0) return
    const scale = window.devicePixelRatio
    const [width, height] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)]
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    const thin = camera.distance * 0.0016
    renderer.setGrid(bounds, colour("--grid"), thin)
    renderer.setMarks(marks, Math.min(0.09, Math.max(0.018, thin * 2)))
    renderer.draw(camera, colour("--scene"))
    if (!camera.isFlying) placeLabels()
  }

  const labelAt = (text: string | number, point: Pos, className = ""): HTMLElement | undefined => {
    const spot = camera.project(point, aspect())
    return spot && h("span", { class: className, style: `left: ${(spot[0] + 1) * 50}%; top: ${(1 - spot[1]) * 50}%` }, text)
  }

  let labelled: string | undefined

  /** Coordinates stand on the two sides of the grid that are nearer to the camera. */
  function placeLabels() {
    const { min, max } = bounds
    const seen = [min, max, ...camera.position(), ...camera.target, aspect()].join()
    if (seen === labelled) return
    labelled = seen
    const [eyeX, , eyeZ] = camera.position() as unknown as Pos
    const nearZ = eyeZ > (min[2] + max[2]) / 2 ? max[2] + 1.5 : min[2] - 1.5
    const nearX = eyeX > (min[0] + max[0]) / 2 ? max[0] + 1.5 : min[0] - 1.5
    const every = (length: number) => Math.ceil(length / MOST_LABELS)
    const numbers = (axis: 0 | 2, point: (value: number) => Pos) => {
      const step = every(max[axis] - min[axis])
      const values = Array.from({ length: Math.ceil((max[axis] - min[axis]) / step) }, (_, index) => min[axis] + index * step)
      return values.map((value) => labelAt(value, point(value + 0.5)))
    }
    labels.replaceChildren(...[
      ...numbers(0, (x) => [x, min[1], nearZ]),
      ...numbers(2, (z) => [nearX, min[1], z]),
      labelAt("x", [max[0] + 1.2, min[1], nearZ], "axis-name"),
      labelAt("z", [nearX, min[1], max[2] + 1.2], "axis-name"),
    ].filter((label) => label !== undefined))
  }

  /** A scene that grows stays in view until somebody moves the camera. */
  let moved = false
  /** In a long scene the camera goes with what changes. The person may turn and zoom, and it still does. */
  let follow: ReturnType<typeof followed>
  let isFollowing = false
  function frame() {
    // A hidden scene must not move the camera that it shares.
    if (canvas.clientWidth === 0 || camera.isFlying) return
    isFollowing = follow !== undefined && (moved || !isFollowing)
    moved = false
    camera.frame(isFollowing ? follow!(store.state.tick) : bounds, aspect())
    redraw()
  }

  new ResizeObserver(redraw).observe(canvas)

  let framed: string | undefined
  store.listen((state, changed) => {
    const { opened } = state
    if (!opened) return
    if (changed("opened")) {
      const before = JSON.stringify(bounds)
      const timelines = timelinesOf(opened)
      bounds = boundsOf(timelines)
      follow = followed(timelines)
      if (framed !== opened.id || (!moved && JSON.stringify(bounds) !== before)) {
        framed = opened.id
        isFollowing = false
        canvas.clientWidth > 0 ? frame() : requestAnimationFrame(frame)
      }
    }
    if (!changed("opened", "tick", "before", "side", "selected", "hovered")) return
    const shown = shownTimeline(state, opened)
    const shownTick = state.before ?? state.tick
    if (isFollowing && follow && !camera.isFlying) camera.lookAt(follow(shownTick))
    renderer.setWorld(worldAt(shown, shownTick))
    renderer.setTick(shownTick)
    const kinds = markedBlocks(state, opened)
    marks = [...kinds].map(([key, kind]) => ({ key, color: colour(`--mark-${kind}`) }))
    const present = [...new Set(kinds.values())]
    render(legend, (Object.keys(MARK_WORDS) as MarkKind[]).filter((kind) => present.includes(kind)).map((kind) => h("li", { class: kind }, MARK_WORDS[kind])))
    redraw()
  })

  const blockUnder = (event: PointerEvent): string | undefined => {
    const { opened } = store.state
    if (!opened) return undefined
    const { left, top, width, height } = canvas.getBoundingClientRect()
    const ray = camera.ray(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2, aspect())
    const world = worldAt(shownTimeline(store.state, opened), store.state.before ?? store.state.tick)
    const found = pick(camera.position(), ray, bounds, (pos) => world.has(keyOf(pos)))
    return found && keyOf(found)
  }

  let drag: { x: number; y: number; moved: number } | undefined
  canvas.addEventListener("contextmenu", (event) => event.preventDefault())
  canvas.addEventListener("pointerdown", (event) => {
    if (camera.isFlying) return
    canvas.setPointerCapture(event.pointerId)
    drag = { x: event.clientX, y: event.clientY, moved: 0 }
    tip.hidden = true
  })
  canvas.addEventListener("pointermove", (event) => {
    if (camera.isFlying) return
    if (!drag) return showTip(event)
    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y]
    drag = { x: event.clientX, y: event.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) }
    moved = true
    if (event.buttons === 2 || event.shiftKey) {
      isFollowing = false
      camera.pan(-dx / canvas.clientHeight, dy / canvas.clientHeight)
    } else camera.turn(-dx * TURN, dy * TURN)
    redraw()
  })
  canvas.addEventListener("pointerup", (event) => {
    if (drag && drag.moved < CLICK_DISTANCE && event.button === 0) {
      const key = blockUnder(event)
      actions.select(key === store.state.selected ? undefined : key)
    }
    drag = undefined
  })
  canvas.addEventListener("pointercancel", () => (drag = undefined))
  canvas.addEventListener("pointerleave", () => (tip.hidden = true))
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault()
    if (camera.isFlying) return
    moved = true
    camera.zoom(Math.exp(event.deltaY * 0.0012))
    redraw()
  }, { passive: false })

  function showTip(event: PointerEvent) {
    const key = blockUnder(event)
    const { opened, tick, before } = store.state
    tip.hidden = key === undefined
    if (key === undefined || !opened) return
    tip.textContent = `${key}  ${stateAt(shownTimeline(store.state, opened), key, before ?? tick)}`
    const { left, top, width } = canvas.getBoundingClientRect()
    tip.style.left = `${Math.min(event.clientX - left + 14, width - tip.offsetWidth - 8)}px`
    tip.style.top = `${event.clientY - top + 18}px`
  }

  return {
    element,
    camera,
    setLooks(looks) {
      renderer.setLooks(looks)
      redraw()
    },
    themeChanged() {
      store.set({ opened: store.state.opened && { ...store.state.opened } })
    },
    turn(yaw, pitch) {
      moved = true
      camera.turn(yaw * KEY_TURN, pitch * KEY_TURN)
      redraw()
    },
    zoom(factor) {
      moved = true
      camera.zoom(factor)
      redraw()
    },
    frame,
    redraw,
    middle(tick) {
      const place = follow?.(tick)
      return place && (place.min.map((low, axis) => (low + place.max[axis]!) / 2) as Pos)
    },
  }
}

function shownTimeline({ side }: AppState, { actual, expected }: Opened) {
  return side === "expected" && expected ? expected : actual
}

/** One mark for each block, the most important one. */
function markedBlocks(state: AppState, opened: Opened): Map<string, MarkKind> {
  const { tick, selected, hovered } = state
  const { run, actual, expected, difference } = opened
  const marked = new Map<string, MarkKind>()
  const mark = (key: string | undefined, kind: MarkKind) => {
    if (key !== undefined && !marked.has(key)) marked.set(key, kind)
  }
  if (expected) for (const key of differences(worldAt(actual, tick), worldAt(expected, tick))) mark(key, "differs")
  if (difference?.tick === tick) mark(difference.key, "differs")
  mark(selected, "selected")
  mark(hovered, "selected")
  for (const operation of run.operations) {
    if (operation.kind !== "act" || effectTick(operation, run) !== tick) continue
    if (operation.action.kind === "use" || operation.action.kind === "break") mark(keyOf(operation.action.pos), "used")
  }
  for (const { key } of changesAt(shownTimeline(state, opened), tick)) mark(key, "changed")
  return marked
}

/** The scenes of both sides, so that the camera stays when a person looks at the other one. */
export const timelinesOf = ({ actual, expected }: Opened): Timeline[] => (expected ? [actual, expected] : [actual])
