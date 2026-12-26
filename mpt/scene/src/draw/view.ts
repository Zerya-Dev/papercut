import type { mat4 } from "gl-matrix"
import type { Bounds } from "./camera.ts"

/** Whether something in a box may be in the picture. A few boxes beside its corners count too. */
export function viewOf(matrix: mat4): (box: Bounds) => boolean {
  const row = (index: number) => [0, 1, 2, 3].map((column) => matrix[column * 4 + index]!)
  const depth = row(3)
  const planes = [[row(0), 1], [row(0), -1], [row(1), 1], [row(1), -1], [row(2), 1]].map(([side, way]) =>
    depth.map((value, index) => value + (way as number) * (side as number[])[index]!)) as [number, number, number, number][]
  return ({ min, max }) => planes.every(([a, b, c, d]) => a * (a > 0 ? max : min)[0] + b * (b > 0 ? max : min)[1] + c * (c > 0 ? max : min)[2] + d >= 0)
}
