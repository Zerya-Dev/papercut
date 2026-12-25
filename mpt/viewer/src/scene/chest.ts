import { BlockModel, BlockState, Cull, Identifier, type Mesh, type Quad, SpecialRenderers, type TextureAtlasProvider } from "deepslate"
import { mat4 } from "gl-matrix"
import type { ModelElement, ModelFace, UvRect } from "./uv.ts"

type Point = [x: number, y: number, z: number]

/** A box whose six sides lie unfolded on a texture, upside down, in pixels. */
interface Unfolded {
  left: number
  top: number
  width: number
  height: number
  depth: number
}

const QUARTERS: Record<string, number> = { south: 0, east: 1, north: 2, west: 3 }
const BLOCK = 16
const SIDES = 6
const TEXTURE = 64

/** Half of a double chest, which deepslate draws as a chest of its own. Nothing for every other block. */
export function doubleChest(name: string, { type, facing = "north" }: Record<string, string>, atlas: TextureAtlasProvider): Mesh | undefined {
  if (type !== "left" && type !== "right") return undefined
  let texture: Identifier | undefined
  const { quads } = SpecialRenderers.getBlockMesh(new BlockState(name, { facing: "south" }), undefined, {
    getTextureAtlas: () => atlas.getTextureAtlas(),
    getTextureUV: (single) => atlas.getTextureUV(texture = Identifier.create(`${single.path}_${type}`)),
  }, Cull.none())
  if (!texture) return undefined

  const region = atlas.getTextureUV(texture)
  const boxes = Array.from({ length: quads.length / SIDES }, (_, box) => half(quads.slice(box * SIDES, (box + 1) * SIDES), type, region, atlas.getTextureAtlas()))
  type Element = NonNullable<ConstructorParameters<typeof BlockModel>[2]>[number]
  const mesh = new BlockModel(undefined, { half: texture.toString() }, boxes as Element[]).getMesh(atlas, Cull.none())
  const turn = mat4.fromTranslation(mat4.create(), [8, 8, 8])
  mat4.rotateY(turn, turn, (QUARTERS[facing]! * Math.PI) / 2)
  return mesh.transform(mat4.translate(turn, turn, [-8, -8, -8]))
}

/** The same box of the single chest, as wide as the texture of the half has it, and up to the other half. */
function half(box: Quad[], type: "left" | "right", [u0, v0, u1]: UvRect, image: ImageData): ModelElement {
  const vertices = box.flatMap((quad) => quad.vertices())
  const [low, high] = ends(vertices.map(({ pos }) => [pos.x * BLOCK, pos.y * BLOCK, pos.z * BLOCK]))
  const pixel = ([u, v]: [number, number]) => [((u - u0) / (u1 - u0)) * TEXTURE, ((v - v0) / (u1 - u0)) * TEXTURE]
  const [start, end] = ends(vertices.map(({ texture }) => pixel(texture!)))
  const lid = ends(box.find((quad) => quad.normal().y > 0.5)!.vertices().map(({ texture }) => pixel(texture!)))
  const [left, top] = start as [number, number]
  const depth = lid[1][1]! - lid[0][1]!

  // The top and the bottom lie side by side, with nothing to the left and right of them.
  const row = Math.round(v0 * image.height) + top
  const first = Math.round(u0 * image.width) + left + depth
  let both = 0
  while (left + depth + both < TEXTURE && image.data[(row * image.width + first + both) * 4 + 3]! > 0) both++
  const width = Math.floor(both / 2)

  // The model faces south, where the left half goes on to the west.
  const x = type === "left" ? 0 : BLOCK - width
  return unfold([x, low[1]!, low[2]!], [x + width, high[1]!, high[2]!], { left, top, width, height: end[1]! - top - depth, depth })
}

const ends = (points: number[][]): [number[], number[]] =>
  [Math.min, Math.max].map((pick) => points[0]!.map((_, axis) => Math.round(pick(...points.map((point) => point[axis]!))))) as [number[], number[]]

/** A box may be lower than its texture: the bottom pixel of the lid is inside the lower part. */
function unfold(from: Point, to: Point, { left, top, width, height, depth }: Unfolded): ModelElement {
  const pixels = (x: number, y: number, w: number, h: number): UvRect => [(left + x) / 4, (top + y) / 4, (left + x + w) / 4, (top + y + h) / 4]
  const tall = to[1] - from[1]
  const side = (x: number, w: number): ModelFace => ({ texture: "#half", uv: pixels(x, depth + height - tall, w, tall), rotation: 180 })
  const [u0, v0, u1, v1] = pixels(depth + width, 0, width, depth)
  return {
    from,
    to,
    faces: {
      down: { texture: "#half", uv: pixels(depth, 0, width, depth) },
      up: { texture: "#half", uv: [u0, v1, u1, v0] },
      west: side(0, depth),
      north: side(depth, width),
      east: side(depth + width, depth),
      south: side(2 * depth + width, width),
    },
  }
}
