import { expect, test } from "vitest"
import { doubleChest } from "../src/scene/chest.ts"

const SIZE = 64
const textures: string[] = []

/** Only the outline counts: the tops and bottoms of a lid and a lower part, both 15 wide, and of a lock 1 wide. */
function image(): ImageData {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4)
  const fill = (x: number, y: number, width: number, height: number) => {
    for (let row = y; row < y + height; row++) for (let column = x; column < x + width; column++) data[(row * SIZE + column) * 4 + 3] = 255
  }
  fill(14, 0, 30, 14)
  fill(14, 19, 30, 14)
  fill(1, 0, 2, 1)
  return { data, width: SIZE, height: SIZE } as ImageData
}

const atlas = {
  getTextureAtlas: image,
  getTextureUV: ({ path }: { path: string }): [number, number, number, number] => (textures.push(path), [0, 0, 1, 1]),
}

test.each([
  ["south", "left", "x", 0, 15, 0, 1],
  ["south", "right", "x", 1, 16, 15, 16],
  ["north", "left", "x", 1, 16, 15, 16],
  ["east", "left", "z", 1, 16, 15, 16],
  ["west", "left", "z", 0, 15, 0, 1],
] as const)("facing %s, the %s half of a double chest reaches its other half", (facing, type, axis, from, to, lockFrom, lockTo) => {
  const { quads } = doubleChest("chest", { facing, type }, atlas)!
  const range = (some: typeof quads) => {
    const places = some.flatMap((quad) => quad.vertices()).map(({ pos }) => Math.round(pos[axis]) + 0)
    return [Math.min(...places), Math.max(...places)]
  }
  expect(quads).toHaveLength(18)
  expect([range(quads.slice(0, 6)), range(quads.slice(6, 12)), range(quads.slice(12))]).toEqual([[from, to], [from, to], [lockFrom, lockTo]])
})

test("other blocks are left to deepslate", () => {
  textures.length = 0
  expect(doubleChest("chest", { facing: "south", type: "single" }, atlas)).toBeUndefined()
  expect(doubleChest("stone", {}, atlas)).toBeUndefined()
  expect(textures).toEqual([])
  doubleChest("waxed_oxidized_copper_chest", { facing: "south", type: "right" }, atlas)
  expect(new Set(textures)).toEqual(new Set(["entity/chest/copper_oxidized_right"]))
})
