import type { Pos } from "../../../src/protocol.ts"
import { CORNERS, type Faces, FLOATS } from "./faces.ts"

/** The see-through faces of one block, `quads` of them from `first` on. */
export interface Cell {
  pos: Pos
  first: number
  quads: number
}

const QUAD = CORNERS * FLOATS
const CLOSE = 1e-4

/**
 * From far to near. A ray never comes nearer to the cell that it starts in on any axis, so what it meets later has a
 * larger sum of distances. This holds for blocks as well as for sections of blocks.
 */
export function farToNear<C extends { pos: Pos }>(cells: readonly C[], eye: Pos): C[] {
  const distance = ({ pos }: C) => pos.reduce((sum, value, axis) => sum + Math.abs(value - eye[axis]!), 0)
  return [...cells].sort((a, b) => distance(b) - distance(a))
}

/**
 * Puts a face before every other face of the block that lies in front of it, such as the cube inside a slime block before
 * the one around it. Only sides that face the camera are drawn, so this order is right from everywhere.
 */
export function insideOut(faces: Faces): Faces {
  const count = faces.length / QUAD
  if (count < 2) return faces
  const planes = Array.from({ length: count }, (_, quad) => planeOf(faces, quad))
  const after = planes.map((front, a) => planes.flatMap((back, b) =>
    (a !== b && facesAlike(front, back) && isBehind(back, front) && !isBehind(front, back) ? [b] : [])))
  const order: number[] = []
  const open = new Set(planes.keys())
  while (open.size > 0) {
    const waits = (quad: number) => after[quad]!.filter((other) => open.has(other)).length
    // Faces that go through each other have no right order. The one that waits for the fewest comes first.
    let next: number | undefined
    let fewest = Infinity
    for (const quad of open) {
      const amount = waits(quad)
      if (amount < fewest) [next, fewest] = [quad, amount]
      if (amount === 0) break
    }
    order.push(next!)
    open.delete(next!)
  }
  const sorted = new Float32Array(faces.length)
  order.forEach((quad, index) => sorted.set(faces.subarray(quad * QUAD, (quad + 1) * QUAD), index * QUAD))
  return sorted
}

interface Plane {
  corners: Pos[]
  normal: Pos
}

function planeOf(faces: Faces, quad: number): Plane {
  const corners = Array.from({ length: CORNERS }, (_, corner) => [...faces.subarray(quad * QUAD + corner * FLOATS, quad * QUAD + corner * FLOATS + 3)] as Pos)
  const [a, b, c] = corners as [Pos, Pos, Pos]
  const [u, v] = [minus(b, a), minus(c, a)]
  const normal: Pos = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const length = Math.hypot(...normal) || 1
  return { corners, normal: normal.map((value) => value / length) as Pos }
}

const isBehind = ({ corners }: Plane, { normal, corners: [start] }: Plane): boolean =>
  corners.every((corner) => dot(minus(corner, start!), normal) <= CLOSE)

/** No camera sees both sides of a sheet at once. */
const facesAlike = (a: Plane, b: Plane): boolean => dot(a.normal, b.normal) > CLOSE - 1

const minus = (a: Pos, b: Pos): Pos => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Pos, b: Pos): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
