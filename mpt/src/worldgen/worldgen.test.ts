import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { mostDifferent } from "./choose.ts"
import { describeDifference, differenceIn } from "./compare.ts"
import type { LayerValues } from "./generator.ts"
import { Random } from "./random.ts"
import type { SavedTerrain } from "./saved.ts"
import { worldgen } from "./worldgen.ts"
import type { RecordedWorld } from "./worlds.ts"

const SMALL: RecordedWorld = { name: "small", dimension: "minecraft:overworld", preset: "minecraft:normal", seed: "42", packs: [], chunks: 20 }

let folder: string
let output: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "mpt-worldgen-"))
  output = ""
  vi.spyOn(console, "log").mockImplementation((text: string) => void (output += `${text}\n`))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(folder, { recursive: true })
})

const run = (papercut: string[], ...args: string[]) => runWith([SMALL], papercut, ...args)

async function runWith(worlds: RecordedWorld[], papercut: string[], ...args: string[]): Promise<number> {
  const fake = (...options: string[]) => ({
    server: ["none"],
    generator: { command: [process.execPath, fileURLToPath(new URL("../fake/generator.ts", import.meta.url)), ...options] },
  })
  const engines = join(folder, "engines.json")
  writeFileSync(engines, JSON.stringify({ vanilla: fake("--ties", "3", ...papercut.slice(0, papercut[1]?.includes("features") ? 2 : 0)), papercut: fake(...papercut), nothing: { server: ["none"] } }))
  vi.stubEnv("MPT_ENGINES", engines)
  output = ""
  return worldgen(args, { worlds, folder, saved: join(folder, "terrain") })
}

test("records chunks without ties and compares them", async () => {
  expect(await run([], "record")).toBe(0)
  const recorded = readFileSync(join(folder, "small.expected"), "utf8")
  expect(recorded).toContain("from fake 1\nworld minecraft:overworld minecraft:normal 42\nlayers noise-biomes terrain heightmaps\n0 0  ")
  expect(recorded.trimEnd().split("\n")).toHaveLength(4 + SMALL.chunks)

  expect(await run([])).toBe(0)
  expect(output).toBe("small: 20 chunks are the same up to heightmaps\n")

  expect(await run([], "record")).toBe(0)
  expect(readFileSync(join(folder, "small.expected"), "utf8")).toBe(recorded)
})

test("records the chunks that were wrong once before the others", async () => {
  const chunks = async (world: Partial<RecordedWorld>) => {
    expect(await runWith([{ ...SMALL, ...world }], [], "record", "--choose")).toBe(0)
    return readFileSync(join(folder, "small.expected"), "utf8").trimEnd().split("\n").slice(4).map((row) => row.split("  ")[0])
  }
  const others = await chunks({})
  expect(await chunks({ always: [[70, 71], [0, 0]] })).toEqual(["70 71", "0 0", ...others.filter((chunk) => chunk !== "0 0")].slice(0, SMALL.chunks))
  expect(await chunks({ always: [[70, 71]], chunks: 1 })).toEqual(["70 71"])
})

test("names the first layer, chunk and block that differ, and shows both columns", async () => {
  await run([], "record")
  expect(await run(["--wrong", "terrain"])).toBe(1)
  expect(output).toMatch(/small: \d+ of 20 chunks differ, first in the layer terrain in \d+\n/)
  expect(output).toMatch(/chunk -?\d+ -?\d+, terrain: first at -?\d+ \d -?\d+, and 256 of 8192 values differ/)
  expect(output).toMatch(/vanilla: air\n +papercut: stone\n/)
  expect(output).toMatch(/\d < air +stone\n/)
  expect(output).toMatch(/again: mpt worldgen live --dimension minecraft:overworld --preset minecraft:normal --seed 42 --chunk/)
})

test("a layer that is missing is no pass, unless it was not asked for", async () => {
  await run([], "record")
  const early = ["--layers", "noise-biomes"]
  expect(await run(early)).toBe(1)
  expect(output).toBe("small: 20 chunks are the same up to noise-biomes, not compared: terrain, heightmaps\n")
  expect(await run(early, "--layer", "noise-biomes")).toBe(0)
  await expect(run([], "-e", "nothing")).rejects.toThrow("nothing has no generator")
})

test("a result for another world is refused", async () => {
  await run([], "record")
  const path = join(folder, "small.expected")
  writeFileSync(path, readFileSync(path, "utf8").replace("normal 42", "normal 43"))
  await expect(run([])).rejects.toThrow("record it again: mpt worldgen record small --choose")
})

test("the live comparison draws the same worlds for the same number", async () => {
  expect(await run([], "live", "--count", "300", "--random", "5")).toBe(0)
  expect(output).toContain("300 chunks in 2 worlds, all the same\n")
  expect(await run(["--wrong", "noise-biomes"], "live", "--random", "5")).toBe(1)
  const first = output
  expect(first).toMatch(/noise-biomes: first at/)
  await run(["--wrong", "noise-biomes"], "live", "--random", "5")
  expect(output).toBe(first)
})

test("a chunk with a tie is left out, but one that was asked for is shown", async () => {
  const wrong = ["--wrong", "terrain"]
  expect(await run(wrong, "live", "--seed", "-7", "--chunk", "-1,4")).toBe(1)
  expect(output).toMatch(/--seed -7 (--pack .* )?--chunk -1,4\n/)
  expect(output).not.toContain("equally well")
  expect(await run(wrong, "live", "--chunk", "3,4")).toBe(1)
  expect(output).toContain("equally well in or around this chunk")
})

test("names the feature that differs", async () => {
  const layers = ["--layers", "terrain,features"]
  expect(await run([...layers, "--wrong-feature", "minecraft:pumpkin"], "live", "--seed", "1", "--chunk", "10,7", "--layer", "features")).toBe(1)
  expect(output).toMatch(/chunk 10 7, features: pumpkin \(step 9, index 1\) for chunk 9 6 changes 1 blocks, and with papercut 1\n +first at 145 0 96,/)
  expect(output).toMatch(/vanilla: pumpkin\n +papercut: tnt\n/)
  expect(output).toContain("the first cause is feature pumpkin in 1")
})

test("saves both sides of a chunk that differs, and what the first wrong feature does", async () => {
  const layers = ["--layers", "terrain,features"]
  expect(await run([...layers, "--wrong-feature", "minecraft:pumpkin"], "live", "--dimension", "overworld", "--seed", "1", "--chunk", "10,7")).toBe(1)
  expect(output).toMatch(/see it: mpt view .*overworld_normal_1_10_7\.json\n/)
  const saved = JSON.parse(readFileSync(join(folder, "terrain/overworld_normal_1_10_7.json"), "utf8")) as SavedTerrain
  expect(saved).toMatchObject({ kind: "terrain", chunk: [10, 7], sides: [{ name: "vanilla" }, { name: "papercut" }], cause: { layer: "features" } })
  const name = (number: number) => saved.names[number]
  const [terrain, features] = saved.layers
  expect(terrain).toMatchObject({ layer: "terrain", from: [144, -8, 96], size: [48, 32, 48], changes: [] })
  expect(terrain!.runs.reduce((sum, count, index) => sum + (index % 2 ? count : 0), 0)).toBe(48 * 32 * 48)
  // One pumpkin in each of the nine chunks is tnt.
  expect(features!.changes).toHaveLength(9 * 3)
  expect(name(features!.changes[2]!)).toBe("tnt")
  const { expected, actual, wrong } = saved.placing!
  expect([expected.length, actual.length]).toEqual([18, 18])
  // The feature before it put grass at the bottom of the same corner, and this one goes beside it.
  const place = 1 * 48 * 32 + 8
  expect(wrong).toMatchObject({ before: 1, expected: [place, 1, expect.any(Number)], actual: [place, 1, expect.any(Number)] })
  expect([wrong!.expected[2]!, wrong!.actual[2]!].map(name)).toEqual(["pumpkin", "tnt"])
})

test("a chunk can be saved without a difference", async () => {
  expect(await run([], "show", "--seed", "1", "--chunk", "-3,4")).toBe(0)
  const saved = JSON.parse(readFileSync(join(folder, "terrain/overworld_normal_1_-3_4.json"), "utf8")) as SavedTerrain
  expect(saved.layers.map(({ layer, changes }) => [layer, changes.length])).toEqual([["noise-biomes", 0], ["terrain", 0]])
  expect(saved.layers[0]).toMatchObject({ from: [-64, -8, 48], size: [12, 8, 12], step: 4 })
  await expect(run([], "show")).rejects.toThrow("--chunk <x,z>")
})

test("features have recorded worlds of their own", async () => {
  const worlds: RecordedWorld[] = [SMALL, { ...SMALL, name: "trees", decorated: true, chunks: 12 }]
  const layers = ["--layers", "terrain,features"]
  expect(await runWith(worlds, layers, "record")).toBe(0)
  expect(readFileSync(join(folder, "small.expected"), "utf8")).toContain("layers terrain\n")
  const trees = readFileSync(join(folder, "trees.expected"), "utf8")
  expect(trees).toContain("layers features\n")
  // The ties are at x = 3 and x = -3, and a chunk needs its neighbours without them, too.
  expect(trees).not.toMatch(/^-?[135] /m)
  expect(await runWith(worlds, [...layers, "--wrong-feature", "minecraft:grass"], "--layer", "features")).toBe(1)
  expect(output).toMatch(/^trees: 12 of 12 chunks differ, first in the layer features in 12\n.*features: grass \(step 9, index 0\)/)
})

test("features on other terrain are not to blame", async () => {
  const layers = ["--layers", "terrain,features"]
  expect(await run([...layers, "--wrong", "terrain", "--wrong-feature", "minecraft:grass"], "live", "--chunk", "10,7", "--layer", "features")).toBe(1)
  expect(output).toMatch(/chunk 9 5, terrain: first at/)
})

test("goes where structures are, and names the start and the piece that differ", async () => {
  const layers = ["--layers", "starts,references,terrain,features", "--sets", "minecraft:huts"]
  expect(await run(layers, "live", "--structures", "huts", "--count", "60")).toBe(0)
  expect(output).toContain("structures: minecraft:huts\n")
  expect(output).toMatch(/60 chunks in \d worlds, all the same/)

  expect(await run([...layers, "--wrong", "starts"], "live", "--structures", "all")).toBe(1)
  expect(output).toMatch(/starts: line 3 of 3 differs, in piece 2\n +start minecraft:hut .*\n +piece .*hut\/room .*\n +vanilla +piece .*hut\/shed .*\n +papercut +piece .*hut\/roof /)
  expect(output).toMatch(/again: mpt worldgen live .* --structures huts /)

  await expect(run(layers, "live", "--structures", "villages")).rejects.toThrow("papercut cannot make minecraft:villages")
  expect(await run(layers, "live", "--structures", "own:huts", "--count", "12")).toBe(0)
  expect(await run(layers, "live", "--count", "24")).toBe(0)
  expect(output).not.toContain("starts")
})

test("records chunks where structures are", async () => {
  const worlds = [{ ...SMALL, name: "huts", decorated: true as const, structures: ["minecraft:huts"] }]
  const layers = ["--layers", "starts,references,terrain,features", "--sets", "minecraft:huts"]
  expect(await runWith(worlds, layers, "record")).toBe(0)
  const recorded = readFileSync(join(folder, "huts.expected"), "utf8")
  expect(recorded).toContain("world minecraft:overworld minecraft:normal 42 minecraft:huts\nlayers starts references terrain features\n")
  const chunks = recorded.trimEnd().split("\n").slice(4).map((row) => row.split(" ").map(Number))
  expect(chunks).toHaveLength(SMALL.chunks)
  expect(chunks.every(([x, z]) => [0, 1].includes(((x! % 4) + 4) % 4) && z! % 4 === 0)).toBe(true)
  expect(await runWith(worlds, layers)).toBe(0)

  expect(await runWith(worlds, [...layers, "--wrong", "starts"])).toBe(1)
  expect(output).toMatch(/chunk .*, starts: line 3 of 3 differs, in piece 2/)
  expect(await runWith(worlds, layers.slice(0, 2))).toBe(1)
  expect(output).toBe("huts: not compared, papercut cannot make minecraft:huts\n")
})

test("the contents of chests come last, and a server may leave them out", async () => {
  const layers = ["--layers", "terrain,features,block-entities"]
  expect(await run([...layers, "--wrong", "block-entities"], "live")).toBe(1)
  expect(output).toMatch(/block-entities: line 1 of 1 differs\n +vanilla .*chests\/hut".*\n +papercut .*chests\/ruin"/)
})

test("what happens once the chunks are ready is a layer of its own", async () => {
  expect(await run(["--layers", "terrain,features,updates", "--wrong", "updates"], "live")).toBe(1)
  expect(output).toMatch(/updates: line 1 of 1 differs\n +vanilla .*fluid minecraft:water 0\n +papercut .*mark\n/)
})

test("mobs that are the same pass, and only chunks with mobs are drawn", async () => {
  expect(await run(["--layers", "terrain,features,structure-mobs,mobs"], "live", "--count", "30")).toBe(0)
  expect(output).toMatch(/30 chunks in \d+ worlds, all the same/)
  await run(["--layers", "terrain,features,mobs", "--wrong", "mobs"], "live", "--layer", "mobs", "--random", "5", "--bugs", "5")
  const drawn = [...output.matchAll(/^chunk (-?\d+) -?\d+, mobs/gm)].map(([, x]) => Math.abs(Number(x) % 3))
  expect(drawn).toEqual([0, 0, 0, 0, 0])
})

test("says which mob is missing", async () => {
  expect(await run(["--layers", "terrain,features,mobs", "--fewer"], "live", "--chunk", "3,7")).toBe(1)
  expect(output).toMatch(/mobs: line 2 of 3 differs\n +vanilla +pig .*\n +papercut +sheep .*\n +papercut lacks this pig\n/)
})

test("says in which fields a mob differs", async () => {
  expect(await run(["--layers", "terrain,features,mobs", "--wrong", "mobs"], "live", "--chunk", "3,7")).toBe(1)
  expect(output).toContain("the pig differs in yaw, variant")
})

test("a side without mobs fails only if they were asked for", async () => {
  const layers = ["--layers", "terrain,features,mobs", "--without", "mobs"]
  expect(await run(layers, "live", "--count", "6")).toBe(0)
  expect(output).toContain("layers terrain, features, not compared: mobs\n")
  await expect(run(layers, "live", "--layer", "mobs")).rejects.toThrow("papercut makes none of these layers: mobs")
  expect(await run(layers, "live", "--layer", "features", "--layer", "mobs", "--count", "6")).toBe(1)
  await expect(run(layers, "--layer", "mobs")).rejects.toThrow("mpt worldgen live --layer mobs")
})

test("a generator that ends at once is an error with its last words", async () => {
  await run([], "record")
  await expect(run(["--broken"])).rejects.toThrow("the generator of papercut ended (3): no blocks here")
})

test("measures both in turns", async () => {
  expect(await run(["--speed", "500"], "bench", "--rounds", "3", "--dimension", "overworld")).toBe(0)
  expect(output).toMatch(/papercut: 0\.00 .* 2\.0 times as fast on one thread and 2\.0 times on all/)
  await expect(run(["--layers", "terrain"], "bench")).rejects.toThrow("papercut does not make whole chunks yet, only: terrain")
})

test("a difference has its place in the world and the column around it", () => {
  const values = (...runs: LayerValues["runs"]): LayerValues => ({ from: [16, -4, 32], size: [2, 4, 2], step: 1, runs })
  const right = values(1, 7, 2, 1, 0, 8)
  expect(differenceIn(right, values(1, 6, 0, 1, 2, 1, 0, 8))).toMatchObject({ pos: [16, -2, 33], count: 1, total: 16 })
  expect(differenceIn(right, values(1, 1, 1, 6, 2, 1, 0, 8))).toBeUndefined()
  expect(differenceIn(right, values(1, 1))).toBe("there are 1 values and not 16")
  expect(differenceIn(right, { ...right, step: 4 })).toBe("step is 4 and not 1")
  const difference = differenceIn(values(0x3f800000, 16), values(0x3f800000, 15, 0x3f800001, 1))
  if (typeof difference !== "object") throw new Error("there is a difference")
  expect(describeDifference("density", difference, ["vanilla", "papercut"])).toContain("vanilla: 1 (3f800000)\n  papercut: 1.0000001192092896 (3f800001)")
})

test("chooses what is new before what is common", () => {
  const traits = [["a"], ["a"], ["a", "b"], ["c"], ["a", "b", "c"], ["a"]]
  expect(mostDifferent(traits, 1, 2)).toEqual([4, 2])
  expect(mostDifferent(traits, 1, 99)).toHaveLength(5)
})

test("a world seed can be any signed 64-bit integer", () => {
  const random = new Random(1)
  const seeds = Array.from({ length: 200 }, () => BigInt(random.worldSeed()))
  expect(seeds.every((seed) => BigInt.asIntN(64, seed) === seed)).toBe(true)
  expect(seeds.some((seed) => seed < 0n) && seeds.some((seed) => seed > 2n ** 61n)).toBe(true)
})
