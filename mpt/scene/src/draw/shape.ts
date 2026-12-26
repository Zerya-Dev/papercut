import type { ReadonlyMat4 } from "gl-matrix"
import { CORNERS, type Faces, FLOATS, lightOf, type Region, type Rgb } from "./faces.ts"
import { colour, type Packed, point, QUAD_WORDS, WORDS } from "./packed.ts"

const TEXTURE_WORDS = 3
/** The two bits beside the colour. */
const HURT = 3 << 30

/** Faces that can be put anywhere, turned in any way. */
export interface Shape {
  quads: number
  /** x y z of each corner. */
  places: Float32Array
  /** x y z of each quad. */
  normals: Float32Array
  /** For each corner its words from the texture on, without the colour. */
  textures: Uint32Array
  /** r g b of each quad. */
  colors: Float32Array
}

export function shapeOf(faces: Faces): Shape {
  const quads = faces.length / FLOATS / CORNERS
  const shape = emptyShape(quads)
  for (let quad = 0; quad < quads; quad++) {
    const at = (corner: number) => faces.subarray((quad * CORNERS + corner) * FLOATS, (quad * CORNERS + corner + 1) * FLOATS)
    setQuad(shape, quad, [0, 1, 2, 3].map((corner) => {
      const [x, y, z, u, v] = at(corner)
      return [x!, y!, z!, u!, v!]
    }), [...at(0).subarray(5, 9)] as Region, [...at(0).subarray(9, 12)] as Rgb)
  }
  return shape
}

export const emptyShape = (quads: number): Shape => ({
  quads,
  places: new Float32Array(quads * CORNERS * 3),
  normals: new Float32Array(quads * 3),
  textures: new Uint32Array(quads * CORNERS * TEXTURE_WORDS),
  colors: new Float32Array(quads * 3),
})

export function setQuad({ places, normals, textures, colors }: Shape, quad: number, corners: readonly number[][], [u0, v0, u1, v1]: Region, color: Rgb) {
  corners.forEach(([x, y, z, u, v], corner) => {
    places.set([x!, y!, z!], (quad * CORNERS + corner) * 3)
    textures.set([point(u!) | (point(v!) << 16), point(u0) | (point(v0) << 16), point(u1) | (point(v1) << 16)], (quad * CORNERS + corner) * TEXTURE_WORDS)
  })
  const [a, b, c] = corners as [number[], number[], number[]]
  const [s, t] = [b, c].map((other) => [0, 1, 2].map((axis) => other[axis]! - a[axis]!)) as [Rgb, Rgb]
  const normal = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]]
  const length = Math.hypot(...normal) || 1
  normals.set(normal.map((value) => value / length), quad * 3)
  colors.set(color, quad * 3)
}

/** Collects the quads of everything that moves, so that the card gets them in one piece. */
export class Collected {
  private words = new Uint32Array(256 * QUAD_WORDS)
  private floats = new Float32Array(this.words.buffer)
  private used = 0

  clear() {
    this.used = 0
  }

  all(): Uint32Array {
    return this.words.subarray(0, this.used)
  }

  /** Its light is that of a block, so it must not be turned. */
  block({ words }: Packed, [x, y, z]: Rgb) {
    const start = this.room(words.length)
    this.words.set(words, start)
    for (let at = start; at < this.used; at += WORDS) {
      this.floats[at]! += x
      this.floats[at + 1]! += y
      this.floats[at + 2]! += z
    }
  }

  shape({ quads, places, normals, textures, colors }: Shape, matrix: ReadonlyMat4, [red, green, blue]: Rgb, isHurt = false) {
    let at = this.room(quads * QUAD_WORDS)
    const [m00, m01, m02, , m10, m11, m12, , m20, m21, m22, , m30, m31, m32] = matrix as unknown as number[] as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number]
    // A mirrored shape shows its quads from behind, unless their corners go the other way round.
    const isMirrored = m00 * (m11 * m22 - m12 * m21) - m10 * (m01 * m22 - m02 * m21) + m20 * (m01 * m12 - m02 * m11) < 0
    for (let quad = 0; quad < quads; quad++) {
      const [nx, ny, nz] = [normals[quad * 3]!, normals[quad * 3 + 1]!, normals[quad * 3 + 2]!]
      const [x, y, z] = [m00 * nx + m10 * ny + m20 * nz, m01 * nx + m11 * ny + m21 * nz, m02 * nx + m12 * ny + m22 * nz]
      const length = Math.hypot(x, y, z) || 1
      const light = lightOf(x / length, y / length, z / length)
      const color = colour(colors[quad * 3]! * red * light) | (colour(colors[quad * 3 + 1]! * green * light) << 10) | (colour(colors[quad * 3 + 2]! * blue * light) << 20) | (isHurt ? HURT : 0)
      for (let index = 0; index < CORNERS; index++, at += WORDS) {
        const corner = quad * CORNERS + (isMirrored ? CORNERS - 1 - index : index)
        const [px, py, pz] = [places[corner * 3]!, places[corner * 3 + 1]!, places[corner * 3 + 2]!]
        this.floats[at] = m00 * px + m10 * py + m20 * pz + m30
        this.floats[at + 1] = m01 * px + m11 * py + m21 * pz + m31
        this.floats[at + 2] = m02 * px + m12 * py + m22 * pz + m32
        for (let word = 0; word < TEXTURE_WORDS; word++) this.words[at + 3 + word] = textures[corner * TEXTURE_WORDS + word]!
        this.words[at + 6] = color
      }
    }
  }

  private room(words: number): number {
    const start = this.used
    this.used += words
    if (this.used > this.words.length) {
      const larger = new Uint32Array(Math.max(this.used, this.words.length * 2))
      larger.set(this.words)
      this.words = larger
      this.floats = new Float32Array(larger.buffer)
    }
    return start
  }
}
