import { type Bounds, Camera, type Label, Looks, type Mark, pick, type Rgb, SceneRenderer, Sharpness } from "@mpt/scene"
import { AIR, changesAt, differencesAt, keyOf, stateAt, type Timeline } from "@mpt/scene/time"
import type { Pos } from "../../../src/protocol.ts"
import type { SceneActions } from "../actions.ts"
import { boundsOf, boundsWith, followed } from "../model/follow.ts"
import { effectTick } from "../model/world.ts"
import type { Opened } from "../model/opened.ts"
import { numbersWithRoom, type Spot, touch } from "./labels.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { mouse, placeTip, rayAt } from "./mouse.ts"

const KEY_TURN = 0.18
const BUILD_MS = 16
const REST_MS = 150
/** Nobody can read more names, and each one costs time while the scene turns. */
const MOST_NAMES = 60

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
const MARK_WORDS: Record<MarkKind, string> = { differs: "Not as recorded", changed: "Changed in this tick", used: "Used by the player", selected: "Selected" }

/** Several scenes that share a camera turn together. */
export function sceneView(store: Store, actions: SceneActions, camera = new Camera()): SceneView {
  const canvas = h("canvas", { "aria-label": "The scene in 3D. Drag to turn it, scroll to zoom, hold Shift and drag to move it.", role: "img" })
  const labels = h("div", { class: "axis-labels", "aria-hidden": "true" })
  const names = h("div", { class: "axis-labels entity-names", "aria-hidden": "true" })
  const tip = h("div", { class: "tip", hidden: true })
  const legend = h("ul", { class: "legend", "aria-label": "Marked blocks" })
  const element = h("div", { class: "scene" }, canvas, labels, names, tip, legend)
  let bounds: Bounds = { min: [0, 0, 0], max: [1, 1, 1] }
  let marks: Mark[] = []
  let named: readonly Label[] = []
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

  const sharpness = new Sharpness()
  let isBuilt = true
  let drawnFrom: string | undefined
  let resting: ReturnType<typeof setTimeout> | undefined
  function isMoving(): boolean {
    const from = [...camera.position(), ...camera.target].join()
    const isMoving = drawnFrom !== undefined && drawnFrom !== from
    drawnFrom = from
    if (isMoving) {
      clearTimeout(resting)
      if (sharpness.moving < 1) resting = setTimeout(drawSoon, REST_MS)
      const began = performance.now()
      if (isBuilt) requestAnimationFrame(() => sharpness.took(performance.now() - began))
    }
    return isMoving
  }

  function draw() {
    if (canvas.clientWidth === 0) return
    const scale = window.devicePixelRatio * (isMoving() ? sharpness.moving : 1)
    const [width, height] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)]
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    const thin = camera.distance * 0.0016
    renderer.setGrid(bounds, colour("--grid"), thin)
    renderer.setMarks(marks, Math.min(0.09, Math.max(0.018, thin * 2)))
    isBuilt = renderer.prepare(camera, BUILD_MS)
    renderer.draw(camera, colour("--scene"))
    if (!isBuilt) drawSoon()
    if (!camera.isFlying) placeLabels()
    placeNames()
  }

  const spotAt = (text: string, point: Pos): Spot | undefined => {
    const spot = camera.project(point, aspect())
    return spot && { text, x: ((spot[0] + 1) / 2) * canvas.clientWidth, y: ((1 - spot[1]) / 2) * canvas.clientHeight }
  }

  let labelled: string | undefined

  /** Coordinates stand on the two sides of the grid that are nearer to the camera. */
  function placeLabels() {
    const { min, max } = bounds
    const seen = [min, max, ...camera.position(), ...camera.target, canvas.clientWidth, canvas.clientHeight].join()
    if (seen === labelled) return
    labelled = seen
    const [eyeX, , eyeZ] = camera.position() as unknown as Pos
    const nearZ = eyeZ > (min[2] + max[2]) / 2 ? max[2] + 1.5 : min[2] - 1.5
    const nearX = eyeX > (min[0] + max[0]) / 2 ? max[0] + 1.5 : min[0] - 1.5
    const names = [spotAt("x", [max[0] + 1.2, min[1], nearZ]), spotAt("z", [nearX, min[1], max[2] + 1.2])].filter((spot) => spot !== undefined)
    const alongX = numbersWithRoom(min[0], max[0], (x) => spotAt(String(x), [x + 0.5, min[1], nearZ]), names)
    const alongZ = numbersWithRoom(min[2], max[2], (z) => spotAt(String(z), [nearX, min[1], z + 0.5]), [...names, ...alongX])
    const label = (className: string) => ({ text, x, y }: Spot) => h("span", { class: className, style: `left: ${x}px; top: ${y}px` }, text)
    labels.replaceChildren(...names.map(label("axis-name")), ...[...alongX, ...alongZ].map(label("")))
  }

  function placeNames() {
    if (named.length === 0 && names.childElementCount === 0) return
    const placed: Spot[] = []
    for (const { text, pos } of named) {
      const spot = placed.length < MOST_NAMES ? spotAt(text, pos as Pos) : undefined
      if (spot && !placed.some((other) => touch(other, spot))) placed.push(spot)
    }
    names.replaceChildren(...placed.map(({ text, x, y }) => h("span", { style: `left: ${x}px; top: ${y}px` }, text)))
  }

  let follow: ReturnType<typeof followed>
  /** A scene that grows, or gets another size, stays in view until somebody moves the camera. */
  function fit() {
    // A hidden scene must not move the camera that it shares.
    if (canvas.clientWidth === 0 || camera.isFlying) return
    camera.frame(camera.isFollowing && follow ? follow(store.state.tick) : bounds, aspect())
    redraw()
  }
  function frame() {
    camera.isFollowing = follow !== undefined && (camera.isMoved || !camera.isFollowing)
    camera.isMoved = false
    fit()
  }

  // At once, because a canvas of another size than its place is blurred until it is drawn again.
  new ResizeObserver(() => {
    if (!camera.isMoved && store.state.opened) fit()
    draw()
  }).observe(canvas)

  store.listen((state, changed) => {
    const { opened, tick } = state
    if (!opened) return
    if (changed("opened", "beside")) {
      const before = JSON.stringify(bounds)
      const timelines = timelinesOf(opened, state.beside?.opened)
      bounds = boundsWith(boundsOf(timelines), [opened, state.beside?.opened].flatMap((each) => each?.tracks.places ?? []))
      follow = followed(timelines)
      const test = JSON.stringify([opened.run.test.file, opened.run.test.name])
      const isNew = camera.framed !== test
      if (isNew) sharpness.forget()
      if (isNew) Object.assign(camera, { framed: test, isMoved: false, isFollowing: follow !== undefined })
      if (isNew || (!camera.isMoved && JSON.stringify(bounds) !== before)) canvas.clientWidth > 0 ? fit() : requestAnimationFrame(fit)
    }
    if (changed("opened", "tick", "part")) named = renderer.showEntities(opened.tracks.at(tick + state.part)).slice()
    if (!changed("opened", "beside", "tick", "selected", "hovered")) return changed("part") ? redraw() : undefined
    if (camera.isFollowing && follow && !camera.isFlying) camera.lookAt(follow(tick))
    renderer.show(opened.actual, tick)
    renderer.setTick(tick)
    const kinds = markedBlocks(state, opened)
    marks = [...kinds].map(([key, kind]) => ({ key, color: colour(`--mark-${kind}`) }))
    const present = [...new Set(kinds.values())]
    const words = (kind: MarkKind) => (kind === "differs" && state.beside ? "Not the same on both" : MARK_WORDS[kind])
    render(legend, (Object.keys(MARK_WORDS) as MarkKind[]).filter((kind) => present.includes(kind)).map((kind) => h("li", { class: kind }, words(kind))))
    redraw()
  })

  const blockUnder = (event: PointerEvent): string | undefined => {
    const { opened } = store.state
    if (!opened) return undefined
    const found = pick(camera.position(), rayAt(canvas, camera, event), bounds, (pos) => stateAt(opened.actual, keyOf(pos), store.state.tick) !== AIR)
    return found && keyOf(found)
  }

  mouse(canvas, camera, {
    redraw,
    moved(isPan) {
      camera.isMoved = true
      if (isPan) camera.isFollowing = false
    },
    click(event) {
      const key = blockUnder(event)
      actions.select(key === store.state.selected ? undefined : key)
    },
    hover: showTip,
  })

  function showTip(event: PointerEvent | undefined) {
    const key = event && blockUnder(event)
    const { opened, tick } = store.state
    tip.hidden = key === undefined
    if (!event || key === undefined || !opened) return
    tip.textContent = `${key}  ${stateAt(opened.actual, key, tick)}`
    placeTip(tip, canvas, event)
  }

  return {
    element,
    camera,
    setLooks(looks) {
      renderer.setLooks(looks)
      const { opened, tick, part } = store.state
      if (opened) named = renderer.showEntities(opened.tracks.at(tick + part)).slice()
      redraw()
    },
    themeChanged() {
      store.set({ opened: store.state.opened && { ...store.state.opened } })
    },
    turn(yaw, pitch) {
      camera.isMoved = true
      camera.turn(yaw * KEY_TURN, pitch * KEY_TURN)
      redraw()
    },
    zoom(factor) {
      camera.isMoved = true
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

/** One mark for each block, the most important one. */
function markedBlocks(state: AppState, opened: Opened): Map<string, MarkKind> {
  const { tick, selected, hovered, beside } = state
  const { run, actual, difference } = opened
  const other = beside ? beside.opened.actual : opened.expected
  const marked = new Map<string, MarkKind>()
  const mark = (key: string | undefined, kind: MarkKind) => {
    if (key !== undefined && !marked.has(key)) marked.set(key, kind)
  }
  if (other) for (const key of differencesAt(actual, other, tick)) mark(key, "differs")
  if (!beside && difference?.tick === tick) mark(difference.key, "differs")
  mark(selected, "selected")
  mark(hovered, "selected")
  for (const operation of run.operations) {
    if (operation.kind !== "act" || effectTick(operation, run) !== tick) continue
    if (operation.action.kind === "use" || operation.action.kind === "break") mark(keyOf(operation.action.pos), "used")
  }
  for (const { key } of changesAt(actual, tick)) mark(key, "changed")
  return marked
}

/** Everything that the scenes on the page show at some time, so that all of them can be seen from the same place. */
export const timelinesOf = ({ actual, expected }: Opened, beside?: Opened): Timeline[] =>
  [actual, expected, beside?.actual, beside?.expected].filter((timeline) => timeline !== undefined)
