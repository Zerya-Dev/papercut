import type { Bounds } from "@mpt/scene"
import { changesAt, posOf, type Timeline } from "@mpt/scene/time"
import type { Place, Pos } from "../../../src/protocol.ts"

/** A scene that is at least this long gets a camera that follows what happens. */
const LONG = 48
/** Machines rest for some ticks between two moves. */
const RECENT = 20
/** What moves should fill at most this part of the scene, or the whole scene is as good. */
const MOST = 0.5

/** How far from the blocks an entity can be and still be in the picture. What falls out of the world must not make the scene tiny. */
const NEAR = { below: 4, beside: 8, above: 32 }

/** With the places of entities, as long as they are near the blocks. */
export function boundsWith({ min, max }: Bounds, places: readonly Place[]): Bounds {
  const [low, high] = [[NEAR.beside, NEAR.below, NEAR.beside], [NEAR.beside, NEAR.above, NEAR.beside]] as const
  const near = places.filter((place) => place.every((value, axis) => value >= min[axis]! - low[axis]! && value <= max[axis]! + high[axis]!))
  const own = around(near.map((place) => place.map(Math.floor) as Pos))
  return own ? union([{ min, max }, own]) : { min, max }
}

export function boundsOf(timelines: readonly Timeline[]): Bounds {
  const all = timelines.map(ownBounds).filter((bounds) => bounds !== undefined)
  return all.length > 0 ? union(all) : { min: [0, 0, 0], max: [1, 1, 1] }
}

const known = new WeakMap<Timeline, { bounds: Bounds | undefined }>()

/** The scene, its camera and the pictures all ask for them. */
function ownBounds(timeline: Timeline): Bounds | undefined {
  let own = known.get(timeline)
  if (!own) known.set(timeline, (own = { bounds: around([...timeline.history.keys()].map(posOf)) }))
  return own.bounds
}

/** For each tick the place to look at, all of the same size, or nothing when the scene is better seen as a whole. */
export function followed(timelines: readonly Timeline[]): ((tick: number) => Bounds) | undefined {
  const longest = longestSide(boundsOf(timelines))
  if (longest < LONG) return undefined
  const ticks = [...new Set(timelines.flatMap(({ changeTicks }) => changeTicks))].sort((a, b) => a - b)
  if (ticks.length === 0) return undefined
  const each = ticks.map((tick) => around(timelines.flatMap((timeline) => changesAt(timeline, tick).map(({ key }) => posOf(key))))!)
  const boxes = ticks.map((last, index) => {
    let first = index
    while (first > 0 && last - ticks[first - 1]! < RECENT) first--
    return union(each.slice(first, index + 1))
  })
  const size = [0, 1, 2].map((axis) => Math.max(...boxes.map(({ min, max }) => max[axis]! - min[axis]!))) as Pos
  if (Math.max(...size) > longest * MOST) return undefined
  return (tick) => {
    const index = Math.max(0, ticks.findLastIndex((other) => other <= tick))
    const { min, max } = boxes[index]!
    const start = min.map((low, axis) => (low + max[axis]! - size[axis]!) / 2) as Pos
    return { min: start, max: start.map((low, axis) => low + size[axis]!) as Pos }
  }
}

const union = (boxes: readonly Bounds[]): Bounds => ({
  min: [0, 1, 2].map((axis) => Math.min(...boxes.map(({ min }) => min[axis]!))) as Pos,
  max: [0, 1, 2].map((axis) => Math.max(...boxes.map(({ max }) => max[axis]!))) as Pos,
})

const longestSide = ({ min, max }: Bounds): number => Math.max(...min.map((low, axis) => max[axis]! - low))

function around(positions: readonly Pos[]): Bounds | undefined {
  const [first] = positions
  if (!first) return undefined
  const [min, max]: [Pos, Pos] = [[...first], [...first]]
  for (const pos of positions) {
    for (const axis of [0, 1, 2] as const) {
      min[axis] = Math.min(min[axis], pos[axis])
      max[axis] = Math.max(max[axis], pos[axis])
    }
  }
  return { min, max: max.map((value) => value + 1) as Pos }
}
