import type { Pos } from "../../../src/protocol.ts"
import { CORNERS, type Faces, FLOATS } from "./faces.ts"
import { SIDES } from "./sides.ts"

/** x y z as floats, u v and the region that they must stay in with 16 bits each, the lit colour with 10 bits each. */
export const WORDS = 7
export const QUAD_WORDS = WORDS * CORNERS

/** Quads that look the same way lie together: first those that are on no axis, then a group for each of `SIDES`. */
export const GROUPS = SIDES.length + 1

export interface Packed {
  words: Uint32Array
  /** The amount in each group. */
  quads: number[]
  min: Pos
  max: Pos
}

const STRAIGHT = 0.9999
export const TEXTURE_STEPS = 2 ** 16
const COLOUR_STEPS = 2 ** 10
const steps = (value: number, most: number, factor = most): number => Math.min(most - 1, Math.round(value * factor))
export const point = (value: number): number => steps(value, TEXTURE_STEPS)
export const colour = (value: number): number => steps(value, COLOUR_STEPS, COLOUR_STEPS - 1)

/** Without `isGrouped` the quads stay in their order. */
export function pack(faces: Faces, isGrouped: boolean): Packed {
  const amount = faces.length / FLOATS / CORNERS
  const groups = Array.from({ length: amount }, (_, quad) => (isGrouped ? groupOf(faces, quad) : 0))
  const order = [...groups.keys()].sort((a, b) => groups[a]! - groups[b]! || a - b)
  const words = new Uint32Array(amount * QUAD_WORDS)
  const floats = new Float32Array(words.buffer)
  const [min, max]: [Pos, Pos] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  let at = 0
  for (const quad of order) {
    for (let from = quad * CORNERS * FLOATS; from < (quad + 1) * CORNERS * FLOATS; from += FLOATS, at += WORDS) {
      const value = (index: number) => faces[from + index]!
      for (const axis of [0, 1, 2] as const) {
        floats[at + axis] = value(axis)
        min[axis] = Math.min(min[axis], value(axis))
        max[axis] = Math.max(max[axis], value(axis))
      }
      for (const pair of [0, 1, 2]) words[at + 3 + pair] = point(value(3 + pair * 2)) | (point(value(4 + pair * 2)) << 16)
      const light = value(12)
      words[at + 6] = colour(value(9) * light) | (colour(value(10) * light) << 10) | (colour(value(11) * light) << 20)
    }
  }
  const quads = new Array<number>(GROUPS).fill(0)
  for (const group of groups) quads[group]!++
  return { words, quads, min, max }
}

function groupOf(faces: Faces, quad: number): number {
  const start = quad * CORNERS * FLOATS
  const edge = (corner: number) => [0, 1, 2].map((axis) => faces[start + corner * FLOATS + axis]! - faces[start + axis]!) as Pos
  const [[ax, ay, az], [bx, by, bz]] = [edge(1), edge(2)]
  const normal: Pos = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx]
  const length = Math.hypot(...normal)
  return SIDES.findIndex(({ axis, way }) => normal[axis] * way > length * STRAIGHT) + 1
}

export function putTriangles(first: number, quads: number, into: Uint32Array, at: number) {
  for (let corner = first * CORNERS; corner < (first + quads) * CORNERS; corner += CORNERS) {
    into[at++] = corner
    into[at++] = corner + 1
    into[at++] = corner + 2
    into[at++] = corner
    into[at++] = corner + 2
    into[at++] = corner + 3
  }
}
