import type { Pos } from "../../../src/protocol.ts"
import type { Bounds, Camera } from "../scene/camera.ts"
import type { Rgb } from "../scene/faces.ts"
import { Looks } from "../scene/looks.ts"
import type { PlacedSection } from "../scene/mesh.ts"
import { pick } from "../scene/pick.ts"
import { type Mark, SceneRenderer } from "../scene/renderer.ts"
import type { Store } from "../state.ts"
import { h, render } from "../ui/dom.ts"
import { mouse, placeTip, rayAt } from "../ui/mouse.ts"
import { keyOf } from "../model/world.ts"
import { isAir, Palette, type Picture, sectionsOf } from "./mesh.ts"
import { differencesOf, indexOf, type OpenedTerrain, placesOf, type Volume } from "./model.ts"
import { colorsOf, comparedVolume, drawnVolume, shownBounds } from "./shown.ts"
import type { TerrainState } from "./state.ts"

/** In each frame, and more when the frames take long anyway. */
const [BUILD_MS, MOST_BUILD_MS] = [12, 80]
/** More frames than this say nothing any more, so then each place gets one, in the colour that means no kind. */
const MOST_MARKS = 1500
const KINDS = { missing: "--mark-missing", extra: "--mark-differs", other: "--mark-changed" }

export interface TerrainScene {
  element: HTMLElement
  setLooks(looks: Looks): void
  themeChanged(): void
  redraw(): void
}

/** One side of the open chunk. */
export function terrainScene(store: Store<TerrainState>, camera: Camera, side: 0 | 1, moved: () => void): TerrainScene {
  const canvas = h("canvas", { "aria-label": "The chunk in 3D. Drag to turn it, scroll to zoom, hold Shift and drag to move it.", role: "img" })
  const caption = h("p", { class: "caption" })
  const tip = h("div", { class: "tip", hidden: true })
  const element = h("div", { class: "scene" }, canvas, caption, tip)
  let looks = new Looks()
  const renderer = new SceneRenderer(canvas, looks)
  let palette: Palette | undefined
  let marks: Mark[] = []
  let bounds: Bounds | undefined
  let sections = new Set<number>()

  let drawing = 0
  const redraw = () => {
    drawing ||= requestAnimationFrame(() => {
      drawing = 0
      draw()
    })
  }
  camera.viewers.add(redraw)
  new ResizeObserver(redraw).observe(canvas)

  const colour = (name: string): Rgb => {
    const [r = 0, g = 0, b = 0] = getComputedStyle(element).getPropertyValue(name).match(/[\d.]+/g)?.map((part) => Number(part) / 255) ?? []
    return [r, g, b]
  }

  function draw() {
    if (canvas.clientWidth === 0 || !bounds) return
    const [width, height] = [canvas.clientWidth, canvas.clientHeight].map((length) => Math.round(length * devicePixelRatio)) as [number, number]
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
    renderer.setMarks(marks, Math.min(0.1, Math.max(0.015, camera.distance * 0.0011)))
    renderer.draw(camera, colour("--scene"))
  }

  // ---- Building, a little in each frame

  let building = 0
  function build(picture: Picture | undefined) {
    cancelAnimationFrame(building)
    const old = sections
    sections = new Set()
    const parts = picture && palette ? sectionsOf(picture, palette) : [][Symbol.iterator]()
    let last = performance.now()
    const work = () => {
      const now = performance.now()
      const end = now + Math.min(MOST_BUILD_MS, Math.max(BUILD_MS, now - last))
      last = now
      let next: IteratorResult<PlacedSection, unknown>
      while (!(next = parts.next()).done) {
        const { name } = next.value
        old.delete(name)
        sections.add(name)
        renderer.setSection(next.value)
        if (performance.now() > end) break
      }
      if (next.done) for (const name of old) renderer.removeSection(name)
      else {
        for (const name of old) sections.add(name)
        building = requestAnimationFrame(work)
      }
      draw()
    }
    work()
  }

  function pictureOf(state: TerrainState, opened: OpenedTerrain): Picture | undefined {
    const volume = drawnVolume(state, opened)
    if (!volume || !bounds) return undefined
    const biomes = state.layer === "noise-biomes" ? opened.layers.get("noise-biomes") : undefined
    return {
      volume, side, bounds,
      hollow: state.hollow,
      onlyDifferent: state.view === "differences" && !biomes,
      ...(biomes && { paint: { volume: biomes, side, colors: colorsOf(biomes) } }),
    }
  }

  /** What the last build was for, so that switching between the sides is at once. */
  let built: string | undefined
  function buildFor(state: TerrainState, opened: OpenedTerrain) {
    const { layer, stage, view, area, place, cut, hollow } = state
    const wanted = JSON.stringify([layer, stage, view === "differences", area, area === "place" && place, cut, hollow])
    if (wanted === built) return
    built = wanted
    build(pictureOf(state, opened))
  }

  store.listen((state, changed) => {
    const { opened, view } = state
    if (!opened) return
    if (changed("opened")) {
      palette = new Palette(opened.names, looks)
      built = undefined
    }
    element.hidden = side === 0 ? view === "tested" || view === "differences" : view === "right"
    if (element.hidden || !changed("opened", "layer", "stage", "view", "area", "place", "cut", "hollow")) return
    bounds = shownBounds(state, opened)
    buildFor(state, opened)
    const compared = comparedVolume(state, opened)
    marks = compared && bounds ? marksOf(compared, bounds, opened.names, colour) : []
    const { name, version } = opened.saved.sides[side]
    render(caption, h("b", {}, state.view === "differences" ? "Only the differences" : name), state.view !== "differences" && version !== "0" && h("span", {}, version))
    redraw()
  })

  // ---- The block under the pointer

  const blockUnder = (event: PointerEvent, volume: Volume, names: readonly string[]): Pos | undefined => {
    const values = volume.sides[side]
    return bounds && pick(camera.position(), rayAt(canvas, camera, event), bounds, ([x, y, z]) => !isAir(names[values[indexOf(volume, x, y, z)]!]!))
  }

  function showTip(event: PointerEvent | undefined) {
    const { state } = store
    const { opened } = state
    const volume = opened && drawnVolume(state, opened)
    const pos = event && volume && blockUnder(event, volume, opened.names)
    tip.hidden = !pos
    if (!pos) return
    const compared = comparedVolume(state, opened)!
    const [right, tested] = compared.sides.map((values) => opened.names[values[indexOf(compared, ...pos)]!] ?? "nothing") as [string, string]
    const [first, second] = opened.saved.sides
    render(tip, h("div", { class: "position" }, pos.join(" ")), right === tested ? h("div", {}, right) : [h("div", {}, `${first.name}: ${right}`), h("div", {}, `${second.name}: ${tested}`)])
    placeTip(tip, canvas, event)
  }

  mouse(canvas, camera, {
    redraw: () => camera.viewers.forEach((viewer) => viewer()),
    moved,
    hover: showTip,
    click(event) {
      const { state } = store
      const { opened } = state
      const volume = opened && drawnVolume(state, opened)
      const pos = volume && blockUnder(event, volume, opened.names)
      if (!pos) return
      const place = placesOf(comparedVolume(state, opened)!).findIndex(({ bounds: { min, max } }) => pos.every((value, axis) => value >= min[axis]! - 1 && value <= max[axis]!))
      if (place >= 0) store.set({ place })
    },
  })

  return {
    element,
    redraw,
    setLooks(next) {
      looks = next
      renderer.setLooks(looks)
      const { state } = store
      if (!state.opened) return
      palette = new Palette(state.opened.names, looks)
      built = undefined
      if (!element.hidden) buildFor(state, state.opened)
    },
    themeChanged() {
      store.set({ opened: store.state.opened && { ...store.state.opened } })
    },
  }
}

function marksOf(volume: Volume, bounds: Bounds, names: readonly string[], colour: (name: string) => Rgb): Mark[] {
  const colors = { missing: colour(KINDS.missing), extra: colour(KINDS.extra), other: colour(KINDS.other) }
  const marks: Mark[] = []
  for (const { pos, height, expected, actual } of differencesOf(volume, bounds)) {
    if (marks.length === MOST_MARKS) {
      return placesOf(volume).slice(0, MOST_MARKS).map(({ bounds: { min, max } }) => ({ key: keyOf(min), size: max.map((value, axis) => value - min[axis]!) as Pos, color: colour("--mark-selected") }))
    }
    const kind = isAir(names[actual]!) ? "missing" : isAir(names[expected]!) ? "extra" : "other"
    marks.push({ key: keyOf(pos), size: [volume.step, height, volume.step], color: colors[kind] })
  }
  return marks
}
