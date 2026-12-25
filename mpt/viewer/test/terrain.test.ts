import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "vitest"
import type { PlacedFeature } from "../../src/worldgen/generator.ts"
import type { SavedTerrain } from "../../src/worldgen/saved.ts"
import { Terrain } from "../server/terrain.ts"
import type { Pos } from "../../src/protocol.ts"
import type { Bounds } from "../src/scene/camera.ts"
import { CORNERS, FLOATS } from "../src/scene/faces.ts"
import type { Looks } from "../src/scene/looks.ts"
import { readTerrainAddress, writeTerrainAddress } from "../src/terrain/address.ts"
import { Palette, type Picture, sectionsOf } from "../src/terrain/mesh.ts"
import { differencesOf, openTerrain, placesOf } from "../src/terrain/model.ts"
import { framedBounds, highest, shownBounds } from "../src/terrain/shown.ts"
import type { TerrainState } from "../src/terrain/state.ts"

const [WIDTH, BOTTOM, HEIGHT] = [48, -8, 32]
const at = (x: number, y: number, z: number) => (x * WIDTH + z) * HEIGHT + y - BOTTOM
const placed = (feature: string, changed = 1): PlacedFeature => ({ chunk: [0, 0], step: 9, index: 0, feature: `minecraft:${feature}`, changed, blocks: "0" })

/** Stone up to 0 with a room at -4 to -2. The other side has two vines more in it, and one block of grass less. */
const saved: SavedTerrain = {
  kind: "terrain",
  format: 1,
  made: 5,
  minecraft: "26.4.1",
  world: { dimension: "minecraft:overworld", preset: "minecraft:normal", seed: "1", packs: [] },
  chunk: [1, 1],
  sides: [{ name: "vanilla", version: "26.4.1" }, { name: "papercut", version: "0" }],
  cause: { chunk: [1, 1], layer: "features", text: "" },
  again: "mpt worldgen live",
  names: ["stone", "air", "cave_vines", "short_grass", "plains", "desert"],
  layers: [
    { layer: "noise-biomes", from: [0, BOTTOM, 0], size: [12, 8, 12], step: 4, runs: [4, 12 * 8 * 12], changes: [9, 2, 5] },
    {
      layer: "features", from: [0, BOTTOM, 0], size: [WIDTH, HEIGHT, WIDTH], step: 1,
      runs: Array.from({ length: WIDTH * WIDTH }, (_, column) => (column === 20 * WIDTH + 20 ? [0, 4, 1, 3, 0, 1, 3, 1, 1, 23] : [0, 8, 1, 24])).flat(),
      changes: [at(20, -3, 20), 2, 2, at(20, 0, 20), 1, 1],
    },
  ],
  placing: {
    expected: [placed("grass"), placed("vines", 0)],
    actual: [placed("grass"), placed("vines", 2)],
    wrong: { before: 1, start: [], expected: [], actual: [at(20, -3, 20), 2, 2] },
  },
}
const opened = openTerrain("a.json", saved)
const features = opened.layers.get("features")!
const state = (changes: Partial<TerrainState> = {}) => ({ layer: "features", stage: "finished", view: "both", area: "all", place: 0, cut: undefined, hollow: false, ...changes }) as TerrainState

test("puts cells that touch together, the largest place first", () => {
  expect(placesOf(features)).toEqual([
    { bounds: { min: [20, -3, 20], max: [21, -1, 21] }, pos: [20, -3, 20], count: 2 },
    { bounds: { min: [20, 0, 20], max: [21, 1, 21] }, pos: [20, 0, 20], count: 1 },
  ])
  expect([...differencesOf(features, { min: [0, -8, 0], max: [48, 24, 48] })].map(({ pos, height, expected, actual }) => [pos, height, opened.names[expected], opened.names[actual]]))
    .toEqual([[[20, -3, 20], 2, "air", "cave_vines"], [[20, 0, 20], 1, "short_grass", "air"]])
  expect([...differencesOf(features, { min: [0, -1, 0], max: [48, 24, 48] })]).toHaveLength(1)
})

test("a cell of a biome is 4 blocks wide", () => {
  expect(placesOf(opened.layers.get("noise-biomes")!)).toEqual([{ bounds: { min: [0, -4, 4], max: [4, 4, 8] }, pos: [0, -4, 4], count: 2 }])
})

test("shows what the first wrong feature does", () => {
  const { index, expected, actual, stages } = opened.wrong!
  expect([index, expected?.changed, actual?.changed]).toEqual([1, 0, 2])
  expect(placesOf(stages.before)).toEqual([])
  expect(placesOf(stages.after).map(({ count }) => count)).toEqual([2])
  expect(placesOf(stages.finished)).toHaveLength(2)
  expect(openTerrain("b", { ...saved, placing: { expected: [], actual: [] } }).wrong).toBeUndefined()
})

test("shows a place, a chunk or all of it, up to the highest block", () => {
  expect(highest(features, opened)).toBe(1)
  expect(shownBounds(state(), opened)).toEqual({ min: [0, -8, 0], max: [48, 1, 48] })
  expect(shownBounds(state({ area: "chunk", cut: -3 }), opened)).toEqual({ min: [16, -8, 16], max: [32, -3, 32] })
  expect(shownBounds(state({ area: "place" }), opened)).toEqual({ min: [12, -8, 12], max: [29, 1, 29] })
  expect(framedBounds(state({ area: "place" }), opened)).toEqual({ min: [16, -7, 16], max: [25, 3, 25] })
})

/** One face for each side in sight, so that they can be counted. */
const looks = {
  of: (block: string) => ({
    isFull: block === "stone",
    faces: (hidden: number) => ({ solid: new Float32Array([0, 1, 2, 3, 4, 5].filter((side) => !((hidden >> side) & 1)).length * CORNERS * FLOATS), seeThrough: new Float32Array() }),
  }),
} as unknown as Looks

function facesOf(picture: Partial<Picture>, within: Bounds = { min: [18, -6, 18], max: [23, 1, 23] }) {
  const sections = [...sectionsOf({ volume: features, side: 0, bounds: within, hollow: false, onlyDifferent: false, ...picture }, new Palette(opened.names, looks))]
  const blocks = sections.flatMap(({ solid }) => solid)
  return { faces: blocks.reduce((sum, { faces }) => sum + faces.length / CORNERS / FLOATS, 0), blocks: blocks.map(({ x, y, z }): Pos => [x, y, z]) }
}

test("draws only sides that touch air, and the cut ones unless it is hollow", () => {
  const [top, grass, room] = [25, 5, 3 * 4 + 2]
  expect(facesOf({}).faces).toBe(top + grass + room + 25 + 4 * 5 * 6)
  // The grass ends where the box does.
  expect(facesOf({ hollow: true }).faces).toBe(top + grass - 1 + room)
  expect(facesOf({ hollow: true }, { min: [18, -6, 18], max: [23, -2, 23] }).faces).toBe(2 * 4 + 1)
})

test("the differences come from the side that has a block", () => {
  expect(facesOf({ side: 1, onlyDifferent: true }).blocks).toEqual([[20, 0, 20], [20, -3, 20], [20, -2, 20]])
})

test("a link shows the same again", () => {
  const shown = { ...state({ area: "place", place: 3, cut: -12, hollow: true, view: "differences", stage: "after" }), id: "a b.json" }
  expect(readTerrainAddress(writeTerrainAddress(shown))).toEqual({ id: "a b.json", layer: "features", stage: "after", view: "differences", area: "place", place: 3, cut: -12, hollow: true })
  expect(readTerrainAddress("?layer=nothing&place=x")).toEqual({})
})

test("lists the saved chunks and reads no other file", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mpt-terrain-"))
  try {
    await writeFile(join(folder, "old.json"), JSON.stringify(saved))
    await writeFile(join(folder, "new.json"), JSON.stringify({ ...saved, made: 6, cause: undefined, placing: undefined, layers: [{ ...saved.layers[1], changes: [] }] }))
    await writeFile(join(folder, "broken.json"), "{")
    await writeFile(join(folder, "run.json"), `{"format":1}`)
    const terrain = new Terrain(folder)
    const entries = await terrain.list()
    expect(entries.map(({ id, layer, feature, different }) => [id, layer, feature, different])).toEqual([["new.json", undefined, undefined, 0], ["old.json", "features", "minecraft:vines", 3]])
    expect(JSON.parse((await terrain.read("old.json"))!)).toEqual(saved)
    for (const id of ["run.json", "broken.json", "../old.json", ""]) expect(await terrain.read(id)).toBeUndefined()
  } finally {
    await rm(folder, { recursive: true })
  }
})
