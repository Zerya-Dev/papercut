import type { Face } from "../../../src/protocol.ts"

/** The bit of a side in a mask is its place here. Neighbours in this list are often seen at once, and then drawn at once. */
export const SIDES: readonly { side: Face; axis: 0 | 1 | 2; way: 1 | -1 }[] = [
  { side: "up", axis: 1, way: 1 },
  { side: "east", axis: 0, way: 1 },
  { side: "south", axis: 2, way: 1 },
  { side: "west", axis: 0, way: -1 },
  { side: "north", axis: 2, way: -1 },
  { side: "down", axis: 1, way: -1 },
]
