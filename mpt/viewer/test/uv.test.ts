import { BlockModel, Cull, Identifier } from "deepslate"
import { describe, expect, test } from "vitest"
import type { Face } from "../../src/protocol.ts"
import { lockUv, type ModelElement, turning, withUv } from "../src/scene/uv.ts"

const SIDES: Face[] = ["up", "down", "north", "south", "west", "east"]
const faces = Object.fromEntries(SIDES.map((side) => [side, { texture: "all" }]))
const step: ModelElement = { from: [8, 8, 2], to: [16, 16, 16], faces }
const quarters = [0, 90, 180, 270]
const atlas = { getTextureAtlas: () => ({}) as ImageData, getTextureUV: (): [number, number, number, number] => [0, 0, 1, 1] }

/** What deepslate draws: for each corner its place and its place on the texture. */
function corners(element: ModelElement, x = 0, y = 0) {
  type Element = NonNullable<ConstructorParameters<typeof BlockModel>[2]>[number]
  const mesh = new BlockModel(undefined, { all: Identifier.create("all").toString() }, [element as Element]).getMesh(atlas, Cull.none())
  return mesh.transform(turning(x, y)).quads.flatMap((quad) => {
    const { x, y, z } = quad.normal()
    return quad.vertices().map(({ pos, texture }) => ({ normal: [x, y, z].map(Math.round), pos: [pos.x, pos.y, pos.z], uv: texture!.map((value) => value * 16) }))
  })
}

/** Seen from outside, the texture stands upright on the four sides, and its top points north on the other two. */
function upright([nx, ny]: number[], [x, y, z]: number[], nz: number): number[] {
  if (ny) return [x!, ny > 0 ? z! : 16 - z!]
  if (nz) return [nz > 0 ? x! : 16 - x!, 16 - y!]
  return [nx! > 0 ? 16 - z! : z!, 16 - y!]
}

const expectUpright = (drawn: ReturnType<typeof corners>) => {
  expect(drawn).toHaveLength(24)
  for (const { normal, pos, uv } of drawn) upright(normal, pos, normal[2]!).forEach((value, axis) => expect(uv[axis]).toBeCloseTo(value, 2))
}

describe("the texture of a face", () => {
  test("is the part in front of the face when the model does not say", () => {
    expectUpright(corners(withUv(step)))
    expect(withUv({ ...step, faces: { up: { texture: "a", uv: [1, 2, 3, 4] } } }).faces!.up!.uv).toEqual([1, 2, 3, 4])
  })

  test("turns with the model", () => {
    expect(() => expectUpright(corners(withUv(step), 0, 90))).toThrow()
  })

  test.each(quarters.flatMap((x) => quarters.map((y) => [x, y] as const)))("stays upright under uvlock at x %i, y %i", (x, y) => {
    expectUpright(corners(lockUv(step, x, y), x, y))
  })
})
