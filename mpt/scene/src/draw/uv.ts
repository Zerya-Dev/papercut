import { glMatrix, mat4, vec3 } from "gl-matrix"
import type { Face } from "../../../src/protocol.ts"

type Point = [number, number, number]
type Uv = [u: number, v: number]
export type UvRect = [u0: number, v0: number, u1: number, v1: number]

export interface ModelFace {
  texture: string
  uv?: UvRect
  cullface?: string
  rotation?: 0 | 90 | 180 | 270
  tintindex?: number
}

export interface ModelElement {
  from: Point
  to: Point
  faces?: Partial<Record<Face, ModelFace>>
}

const NORMALS: Record<Face, Point> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] }

/** Where a point of a side lies on a texture that fills the whole side of a block. */
const ON_TEXTURE: Record<Face, (point: Point) => Uv> = {
  up: ([x, , z]) => [x, z],
  down: ([x, , z]) => [x, 16 - z],
  north: ([x, y]) => [16 - x, 16 - y],
  south: ([x, y]) => [x, 16 - y],
  west: ([, y, z]) => [z, 16 - y],
  east: ([, y, z]) => [16 - z, 16 - y],
}

const ON_SIDE: Record<Face, (uv: Uv) => Point> = {
  up: ([u, v]) => [u, 16, v],
  down: ([u, v]) => [u, 0, 16 - v],
  north: ([u, v]) => [16 - u, 16 - v, 0],
  south: ([u, v]) => [u, 16 - v, 16],
  west: ([u, v]) => [0, 16 - v, u],
  east: ([u, v]) => [16, 16 - v, 16 - u],
}

/** The part of the texture that a face without `uv` shows. */
function naturalUv(side: Face, { from, to }: ModelElement): UvRect {
  const [a, b] = [ON_TEXTURE[side](from), ON_TEXTURE[side](to)]
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
}

/** deepslate 0.27.3 takes the wrong part for some sides when a face has no `uv`. */
export function withUv<E extends ModelElement>(element: E): E {
  const faces = Object.entries(element.faces ?? {}).map(([side, face]) => [side, { ...face, uv: face.uv ?? naturalUv(side as Face, element) }])
  return { ...element, faces: Object.fromEntries(faces) }
}

/** How a block state turns its model: first around x, then around y, both against the sun. */
export function turning(x: number, y: number): mat4 {
  const turn = mat4.fromTranslation(mat4.create(), [8, 8, 8])
  mat4.rotateY(turn, turn, -glMatrix.toRadian(y))
  mat4.rotateX(turn, turn, -glMatrix.toRadian(x))
  return mat4.translate(turn, turn, [-8, -8, -8])
}

/** `uvlock`: the model turns, but its textures stay as they would be on a block that did not turn. */
export function lockUv<E extends ModelElement>(element: E, x: number, y: number): E {
  const turn = turning(x, y)
  const faces = Object.entries(withUv(element).faces!).map(([name, face]) => {
    const side = name as Face
    const target = turnedSide(side, turn)
    const corners = cornersOf(face!.uv!, face!.rotation ?? 0)
      .map((uv) => ON_TEXTURE[target](transformed(ON_SIDE[side](uv), turn)).map(tidy) as Uv)
    return [side, { ...face, ...fromCorners(corners) }]
  })
  return { ...element, faces: Object.fromEntries(faces) }
}

export function turnedSide(side: Face, turn: mat4): Face {
  const [x, y, z] = vec3.sub(vec3.create(), transformed(NORMALS[side], turn), transformed([0, 0, 0], turn)) as unknown as Point
  return (Object.keys(NORMALS) as Face[]).find((name) => NORMALS[name][0] * x + NORMALS[name][1] * y + NORMALS[name][2] * z > 0.5)!
}

/** Turning by quarters leaves tiny errors behind. */
const tidy = (value: number): number => Math.round(value * 1024) / 1024 + 0

function transformed(point: Point, matrix: mat4): Point {
  return [...vec3.transformMat4(vec3.create(), point, matrix)] as Point
}

/** In the order of the corners of a face. `rotation` moves the texture on by whole corners. */
function cornersOf([u0, v0, u1, v1]: UvRect, rotation: number): Uv[] {
  const corners: Uv[] = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]
  return corners.map((_, index) => corners[(index + rotation / 90) % 4]!)
}

function fromCorners(corners: Uv[]): Pick<ModelFace, "uv" | "rotation"> {
  for (const rotation of [0, 90, 180, 270] as const) {
    const first = (4 - rotation / 90) % 4
    const [bottomLeft, topRight] = [corners[first]!, corners[(first + 2) % 4]!]
    const uv: UvRect = [bottomLeft[0], topRight[1], topRight[0], bottomLeft[1]]
    if (cornersOf(uv, rotation).every(([u, v], index) => u === corners[index]![0] && v === corners[index]![1])) return { uv, rotation }
  }
  throw new Error("the corners of a face are not a rectangle")
}
