import type { Quad } from "deepslate"
import type { Face } from "../../../src/protocol.ts"

export type Rgb = [number, number, number]
export type Region = [u0: number, v0: number, u1: number, v1: number]

/** x y z, u v, the texture region that u v must stay in, r g b, light */
export const FLOATS = 13
export const CORNERS = 4

/** Four corners for each face, `FLOATS` numbers for each corner. */
export type Faces = Float32Array

const LIGHT_UP = 1
const LIGHT_DOWN = 0.55
const LIGHT_NORTH_SOUTH = 0.82
const LIGHT_EAST_WEST = 0.68

export function facesOf(quads: readonly Quad[]): Faces {
  const faces = new Float32Array(quads.length * CORNERS * FLOATS)
  let at = 0
  for (const quad of quads) {
    const { x, y, z } = quad.normal()
    const light = lightOf(x, y, z)
    for (const { pos, texture = [0, 0], textureLimit = [0, 0, 1, 1], color } of quad.vertices()) {
      faces.set([pos.x, pos.y, pos.z, ...texture, ...textureLimit, ...color, light], at)
      at += FLOATS
    }
  }
  return faces
}

export interface Box {
  from: Rgb
  to: Rgb
  color: Rgb
}

/** The sides that a neighbour hides. */
export type Hidden = Partial<Record<Face, boolean>>

const SIDES: { side: Face; normal: Rgb; corners: [Rgb, Rgb, Rgb, Rgb] }[] = [
  { side: "up", normal: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { side: "down", normal: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { side: "south", normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { side: "north", normal: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
  { side: "east", normal: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { side: "west", normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
]

const TILE_CORNERS = [[0, 1], [1, 1], [1, 0], [0, 0]] as const

/** Boxes with a darker edge, so that neighbours of one colour stay apart. */
export function boxFaces(boxes: readonly Box[], tile: Region, hidden: Hidden): Faces {
  const [u0, v0, u1, v1] = tile
  return facesOfBoxes(boxes, tile, (corner) => [u0 + (u1 - u0) * TILE_CORNERS[corner]![0], v0 + (v1 - v0) * TILE_CORNERS[corner]![1]], hidden, lightOf)
}

/** Boxes in one plain colour, for lines and marks. */
export function plainFaces(boxes: readonly Box[], [u0, v0, u1, v1]: Region): Faces {
  return facesOfBoxes(boxes, [u0, v0, u1, v1], () => [(u0 + u1) / 2, (v0 + v1) / 2], undefined, () => 1)
}

function facesOfBoxes(
  boxes: readonly Box[],
  limit: Region,
  texture: (corner: number) => [number, number],
  hidden: Hidden | undefined,
  light: (...normal: Rgb) => number,
): Faces {
  const faces = new Float32Array(boxes.length * SIDES.length * CORNERS * FLOATS)
  let at = 0
  for (const { from, to, color } of boxes) {
    for (const { side, normal, corners } of SIDES) {
      if (hidden?.[side] && touches(from, to, normal)) continue
      corners.forEach((corner, index) => {
        corner.forEach((end, axis) => (faces[at + axis] = end ? to[axis]! : from[axis]!))
        faces.set(texture(index), at + 3)
        faces.set(limit, at + 5)
        faces.set(color, at + 9)
        faces[at + 12] = light(...normal)
        at += FLOATS
      })
    }
  }
  return faces.slice(0, at)
}

function touches(from: Rgb, to: Rgb, normal: Rgb): boolean {
  return normal.every((value, axis) => value === 0 || (value > 0 ? to[axis] === 1 : from[axis] === 0))
}

/** Copies whole blocks next to each other into one buffer. */
export function place(parts: readonly { faces: Faces; x: number; y: number; z: number }[]): Faces {
  const all = new Float32Array(parts.reduce((sum, part) => sum + part.faces.length, 0))
  let at = 0
  for (const { faces, x, y, z } of parts) {
    all.set(faces, at)
    for (let corner = at; corner < at + faces.length; corner += FLOATS) {
      all[corner]! += x
      all[corner + 1]! += y
      all[corner + 2]! += z
    }
    at += faces.length
  }
  return all
}

function lightOf(x: number, y: number, z: number): number {
  const vertical = y > 0 ? LIGHT_UP : LIGHT_DOWN
  return x * x * LIGHT_EAST_WEST + y * y * vertical + z * z * LIGHT_NORTH_SOUTH
}
