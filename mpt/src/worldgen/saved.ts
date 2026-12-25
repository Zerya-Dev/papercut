import type { PlacedFeature } from "./generator.ts"
import type { Chunk, World } from "./worlds.ts"

/** The 3 x 3 chunks around one chunk as two generators make them, a file for the viewer. The right side comes first. */
export interface SavedTerrain {
  kind: "terrain"
  format: 1
  /** Milliseconds since 1970. */
  made: number
  minecraft: string
  world: World
  chunk: Chunk
  sides: [SavedSide, SavedSide]
  /** Where they part first, also when that is a layer that is not in `layers`. */
  cause?: { chunk: Chunk; layer: string; text: string }
  /** The command that compares the chunk again. */
  again: string
  /** What the numbers in `runs` and `Changes` stand for. */
  names: string[]
  layers: SavedLayer[]
  placing?: SavedPlacing
}

export interface SavedSide {
  name: string
  version: string
}

/** A box of values in the order of the protocol. */
export interface SavedLayer {
  layer: string
  from: [x: number, y: number, z: number]
  size: [x: number, y: number, z: number]
  step: number
  /** The right side: a value and how often it follows, in turns. */
  runs: number[]
  /** What the other side has instead. */
  changes: Changes
}

/** Where a run starts, how long it is and its value, in turns. */
export type Changes = number[]

/** All features in the order in which they are placed, and what the first wrong one does. */
export interface SavedPlacing {
  expected: PlacedFeature[]
  actual: PlacedFeature[]
  wrong?: {
    /** So many features before it are the same. It can be past the end of one list. */
    before: number
    /** The right side at that moment, against the finished one in the layer `features`. */
    start: Changes
    /** What each side then changes. */
    expected: Changes
    actual: Changes
  }
}
