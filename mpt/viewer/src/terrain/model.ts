import type { Pos } from "../../../src/protocol.ts"
import type { Changes, SavedTerrain } from "../../../src/worldgen/saved.ts"
import type { PlacedFeature } from "../../../src/worldgen/generator.ts"
import type { Bounds } from "../scene/camera.ts"

/** A box of values from both sides, in the order x, z, y. */
export interface Volume {
  from: Pos
  size: Pos
  /** So many blocks on each axis have the same value. */
  step: number
  sides: readonly [Uint16Array, Uint16Array]
}

/** Cells next to each other that differ. */
export interface Place {
  bounds: Bounds
  /** Its first cell, in the order of the layer. */
  pos: Pos
  count: number
}

/** Moments of the layer with the features. */
export const STAGES = ["before", "after", "finished"] as const
export type Stage = (typeof STAGES)[number]

export interface OpenedTerrain {
  id: string
  minecraft: string
  saved: SavedTerrain
  names: readonly string[]
  layers: ReadonlyMap<string, Volume>
  /** The first feature that does something else. */
  wrong: { index: number; expected: PlacedFeature | undefined; actual: PlacedFeature | undefined; stages: Record<Stage, Volume> } | undefined
}

export function openTerrain(id: string, saved: SavedTerrain): OpenedTerrain {
  const layers = new Map(saved.layers.map(({ layer, from, size, step, runs, changes }) => {
    const right = expand(runs, size[0] * size[1] * size[2])
    return [layer, { from, size, step, sides: [right, changed(right, changes)] } satisfies Volume]
  }))
  const { wrong, expected = [], actual = [] } = saved.placing ?? {}
  const finished = layers.get("features")
  const box = finished && { from: finished.from, size: finished.size, step: 1 }
  const start = finished && wrong && changed(finished.sides[0], wrong.start)
  return {
    id,
    minecraft: saved.minecraft,
    saved,
    names: saved.names,
    layers,
    wrong: box && start && {
      index: wrong.before,
      expected: expected[wrong.before],
      actual: actual[wrong.before],
      stages: {
        before: { ...box, sides: [start, start] },
        after: { ...box, sides: [changed(start, wrong.expected), changed(start, wrong.actual)] },
        finished,
      },
    },
  }
}

function expand(runs: readonly number[], length: number): Uint16Array {
  const values = new Uint16Array(length)
  let at = 0
  for (let run = 0; run < runs.length; run += 2) values.fill(runs[run]!, at, (at += runs[run + 1]!))
  return values
}

function changed(values: Uint16Array, changes: Changes): Uint16Array {
  if (changes.length === 0) return values
  const next = values.slice()
  for (let index = 0; index < changes.length; index += 3) next.fill(changes[index + 2]!, changes[index], changes[index]! + changes[index + 1]!)
  return next
}

/** Where the block is in the values, or -1 outside. */
export function indexOf({ from, size: [width, height, depth], step }: Volume, x: number, y: number, z: number): number {
  const [cellX, cellY, cellZ] = [Math.floor((x - from[0]) / step), Math.floor((y - from[1]) / step), Math.floor((z - from[2]) / step)]
  if (cellX < 0 || cellY < 0 || cellZ < 0 || cellX >= width || cellY >= height || cellZ >= depth) return -1
  return (cellX * depth + cellZ) * height + cellY
}

/** The first block of a cell. */
export function posOfIndex({ from, size: [, height, depth], step }: Volume, index: number): Pos {
  const column = Math.floor(index / height)
  return [from[0] + Math.floor(column / depth) * step, from[1] + (index % height) * step, from[2] + (column % depth) * step]
}

export const boundsOf = ({ from, size, step }: Volume): Bounds => ({ min: from, max: from.map((low, axis) => low + size[axis]! * step) as Pos })

const known = new WeakMap<Volume, Place[]>()

/** The largest first. */
export function placesOf(volume: Volume): Place[] {
  let places = known.get(volume)
  if (!places) {
    places = findPlaces(volume)
    known.set(volume, places)
  }
  return places
}

function findPlaces(volume: Volume): Place[] {
  const { size: [width, height, depth], step, sides: [right, tested] } = volume
  if (right === tested) return []
  const open = new Set<number>()
  for (let index = 0; index < right.length; index++) if (right[index] !== tested[index]) open.add(index)
  const places: Place[] = []
  for (const first of open) {
    open.delete(first)
    const cells = [first]
    const min: Pos = [Infinity, Infinity, Infinity]
    const max: Pos = [-Infinity, -Infinity, -Infinity]
    for (let at = 0; at < cells.length; at++) {
      const pos = posOfIndex(volume, cells[at]!)
      for (const axis of [0, 1, 2] as const) {
        min[axis] = Math.min(min[axis], pos[axis])
        max[axis] = Math.max(max[axis], pos[axis] + step)
      }
      const column = Math.floor(cells[at]! / height)
      const [x, y, z] = [Math.floor(column / depth), cells[at]! % height, column % depth]
      for (let nextX = Math.max(0, x - 1); nextX <= Math.min(width - 1, x + 1); nextX++) {
        for (let nextZ = Math.max(0, z - 1); nextZ <= Math.min(depth - 1, z + 1); nextZ++) {
          for (let nextY = Math.max(0, y - 1); nextY <= Math.min(height - 1, y + 1); nextY++) {
            const next = (nextX * depth + nextZ) * height + nextY
            if (open.delete(next)) cells.push(next)
          }
        }
      }
    }
    places.push({ bounds: { min, max }, pos: posOfIndex(volume, first), count: cells.length })
  }
  return places.sort((a, b) => b.count - a.count)
}

/** Cells above each other that differ in the same way. */
export interface Difference {
  pos: Pos
  height: number
  expected: number
  actual: number
}

export function* differencesOf(volume: Volume, { min, max }: Bounds): Generator<Difference> {
  const { step, sides: [right, tested], size: [width, height, depth], from } = volume
  if (right === tested) return
  const low = [0, 1, 2].map((axis) => Math.max(0, Math.floor((min[axis]! - from[axis]!) / step))) as Pos
  const high = [width, height, depth].map((length, axis) => Math.min(length, Math.ceil((max[axis]! - from[axis]!) / step))) as Pos
  for (let x = low[0]; x < high[0]; x++) {
    for (let z = low[2]; z < high[2]; z++) {
      const start = (x * depth + z) * height
      for (let index = start + low[1]; index < start + high[1]; index++) {
        const [expected, actual] = [right[index]!, tested[index]!]
        if (expected === actual) continue
        const first = index
        while (index + 1 < start + high[1] && right[index + 1] === expected && tested[index + 1] === actual) index++
        yield { pos: posOfIndex(volume, first), height: (index - first + 1) * step, expected, actual }
      }
    }
  }
}
