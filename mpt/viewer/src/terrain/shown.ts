import type { Bounds } from "../scene/camera.ts"
import type { Rgb } from "../scene/faces.ts"
import { boundsOf, type OpenedTerrain, type Place, placesOf, type Volume } from "./model.ts"
import type { TerrainState } from "./state.ts"

const AROUND = 8
const NEAR = 4
const CHUNK = 16

/** Far apart from each other, the first for the most common biomes. */
const COLORS: Rgb[] = [0x5b9f58, 0x4d7fc4, 0xd6b656, 0xa566b8, 0xc9654c, 0x55b7ae, 0xd98fae, 0x8f9391, 0x8fb83e, 0x6f62c9, 0xb98a55, 0x3f7f73, 0xd8d8d2, 0x8a3f52]
  .map((color) => [color >> 16, (color >> 8) & 255, color & 255].map((part) => part / 255) as Rgb)

/** The values that are compared. */
export function comparedVolume({ layer, stage }: TerrainState, { layers, wrong }: OpenedTerrain): Volume | undefined {
  return layer === "features" && wrong ? wrong.stages[stage] : layers.get(layer)
}

/** The blocks that are drawn. Biomes have none of their own. */
export function drawnVolume(state: TerrainState, opened: OpenedTerrain): Volume | undefined {
  if (state.layer !== "noise-biomes") return comparedVolume(state, opened)
  return opened.layers.get("terrain") ?? opened.layers.get("substances")
}

export function placeOf(state: TerrainState, opened: OpenedTerrain): Place | undefined {
  const volume = comparedVolume(state, opened)
  return volume && placesOf(volume)[state.place]
}

/** What is in sight, without the part above the cut. */
export function shownBounds(state: TerrainState, opened: OpenedTerrain): Bounds | undefined {
  const volume = drawnVolume(state, opened)
  if (!volume) return undefined
  const whole = boundsOf(volume)
  const place = state.area === "place" ? placeOf(state, opened)?.bounds : undefined
  const [x, z] = opened.saved.chunk
  const wanted: Bounds = place
    ? { min: place.min.map((value) => value - AROUND) as Bounds["min"], max: place.max.map((value) => value + AROUND) as Bounds["max"] }
    : state.area === "all" ? whole : { min: [x * CHUNK, whole.min[1], z * CHUNK], max: [(x + 1) * CHUNK, whole.max[1], (z + 1) * CHUNK] }
  const top = Math.min(wanted.max[1], highest(volume, opened), state.cut ?? Infinity)
  const min = wanted.min.map((value, axis) => Math.max(value, whole.min[axis]!)) as Bounds["min"]
  return { min, max: [Math.min(wanted.max[0], whole.max[0]), Math.max(min[1] + 1, Math.min(top, whole.max[1])), Math.min(wanted.max[2], whole.max[2])] }
}

/** The camera comes nearer to a place than to all that is in sight around it. */
export function framedBounds(state: TerrainState, opened: OpenedTerrain): Bounds | undefined {
  const place = state.area === "place" ? placeOf(state, opened)?.bounds : undefined
  if (!place) return shownBounds(state, opened)
  return { min: place.min.map((value) => value - NEAR) as Bounds["min"], max: place.max.map((value) => value + NEAR) as Bounds["max"] }
}

const heights = new WeakMap<Volume, number>()

/** One above the highest block, because half of a world is air. */
export function highest(volume: Volume, { names }: OpenedTerrain): number {
  let top = heights.get(volume)
  if (top === undefined) {
    const { size: [, height], from, sides } = volume
    const air = names.indexOf("air")
    top = 0
    for (const values of sides) {
      for (let index = 0; index < values.length; index++) {
        const y = index % height
        // Below what is already known, nothing in this column matters.
        if (y < top) index += top - y - 1
        else if (values[index] !== air) top = y + 1
      }
    }
    top += from[1]
    heights.set(volume, top)
  }
  return top
}

const painted = new WeakMap<Volume, Map<number, Rgb>>()

/** A colour for each value of the layer, the most common one first. */
export function colorsOf(volume: Volume): ReadonlyMap<number, Rgb> {
  let colors = painted.get(volume)
  if (!colors) {
    const counts = new Map<number, number>()
    for (const values of volume.sides) for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
    const common = [...counts].sort(([, a], [, b]) => b - a).map(([value]) => value)
    colors = new Map(common.map((value, index) => [value, COLORS[index % COLORS.length]!]))
    painted.set(volume, colors)
  }
  return colors
}
