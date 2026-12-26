import { mat4, type ReadonlyMat4 } from "gl-matrix"
import type { Region, Rgb } from "./faces.ts"
import type { MobTextures } from "./mob-textures.ts"
import { type Collected, emptyShape, setQuad, type Shape } from "./shape.ts"

/** One layer of a mob, as the game's own code builds it: 16 to a block, y down, turns in radians. */
export interface Model {
  /** Such as `entity/cow/cow`, by which the atlas knows it. */
  texture: string
  root: ModelPart
  /** From the root, in blocks, to the place of the entity: size, turn, and falling over. By columns, as gl-matrix has it. */
  matrix: ArrayLike<number>
  /** ARGB in one number, for the colours of sheep and fish. */
  tint: number
}

export interface ModelPart {
  /** x y z, the turns around x y z, and the scale of x y z. */
  pose: readonly number[]
  visible: boolean
  cubes: readonly { sides: readonly { corners: readonly { x: number; y: number; z: number; u: number; v: number }[] }[] }[]
  children: Readonly<Record<string, ModelPart>>
}

const PIXEL = 1 / 16

export class ModelShapes {
  private readonly textures: Pick<MobTextures, "region">
  /** By the cubes, which stay the same while a mob moves, and where their texture is. */
  private readonly shapes = new WeakMap<ModelPart["cubes"], Map<Region, Shape>>()

  constructor(textures: Pick<MobTextures, "region">) {
    this.textures = textures
  }

  put({ texture, root, matrix, tint }: Model, place: Rgb, isHurt: boolean, into: Collected) {
    const region = this.textures.region(texture)
    if (!region) return
    const placed = mat4.fromTranslation(mat4.create(), place)
    mat4.multiply(placed, placed, matrix as mat4)
    mat4.scale(placed, placed, [PIXEL, PIXEL, PIXEL])
    const share = (shift: number) => ((tint >>> shift) & 0xff) / 0xff
    this.part(root, placed, region, [share(16), share(8), share(0)], isHurt, into)
  }

  private part({ pose, visible, cubes, children }: ModelPart, parent: ReadonlyMat4, region: Region, color: Rgb, isHurt: boolean, into: Collected) {
    if (!visible) return
    const [x = 0, y = 0, z = 0, turnX = 0, turnY = 0, turnZ = 0, wide = 1, high = 1, deep = 1] = pose
    const matrix = mat4.translate(mat4.create(), parent, [x, y, z])
    mat4.rotateZ(matrix, matrix, turnZ)
    mat4.rotateY(matrix, matrix, turnY)
    mat4.rotateX(matrix, matrix, turnX)
    mat4.scale(matrix, matrix, [wide, high, deep])
    if (cubes.length > 0) into.shape(this.shapeOf(cubes, region), matrix, color, isHurt)
    for (const child of Object.values(children)) this.part(child, matrix, region, color, isHurt, into)
  }

  private shapeOf(cubes: ModelPart["cubes"], region: Region): Shape {
    const known = this.shapes.get(cubes) ?? new Map<Region, Shape>()
    this.shapes.set(cubes, known)
    let shape = known.get(region)
    if (!shape) {
      const [u0, v0, u1, v1] = region
      const sides = cubes.flatMap(({ sides }) => sides)
      shape = emptyShape(sides.length)
      const share = (value: number) => (Number.isNaN(value) ? 0.5 : value)
      sides.forEach(({ corners }, quad) => {
        const placed = corners.map(({ x, y, z, u, v }) => [x, y, z, u0 + (u1 - u0) * share(u), v0 + (v1 - v0) * share(v)])
        const [us, vs] = [placed.map((corner) => corner[3]!), placed.map((corner) => corner[4]!)]
        setQuad(shape!, quad, placed, [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)], [1, 1, 1])
      })
      known.set(region, shape)
    }
    return shape
  }
}
