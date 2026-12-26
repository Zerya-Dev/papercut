import { execFile } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { promisify } from "node:util"
import { gzipSync } from "node:zlib"
import { afterAll, expect, test } from "vitest"
import type { Pos } from "../protocol.ts"
import { Project, removeProjects } from "../fake/project.ts"
import { type Blocks, sponge, structure } from "../fake/schematics.ts"
import { type Nbt, nbtFile, type NbtValue } from "../outside/nbt.ts"

const [READER, CLI] = ["../fake/read-schematic.ts", "../cli.ts"].map((path) => fileURLToPath(new URL(path, import.meta.url))) as [string, string]
const HEAP = "--max-old-space-size=256"
/** What these files need with room to spare, to notice when it grows. It is not the most that any file can take. */
const MOST_MEGABYTES = 350
/** Milliseconds of CPU time, which hardly depend on what else the machine does. */
const LONGEST = 5_000
/** Only for what never ends: a busy machine can take many times as long. */
const TIMEOUT = 180_000

const folder = mkdtempSync(join(tmpdir(), "mpt-hostile-"))
mkdirSync(join(folder, ".git"))
afterAll(() => {
  rmSync(folder, { recursive: true, force: true })
  removeProjects()
})

let files = 0
function write(bytes: Uint8Array, extension: string): string {
  const path = join(folder, `file-${files++}.${extension}`)
  writeFileSync(path, bytes)
  return path
}

interface Answer {
  message: string
  fine: number
  slowest: number
  cpuMs: number
  megabytes: number
}

const LIMITS = { timeout: TIMEOUT, killSignal: "SIGKILL", maxBuffer: Infinity } as const

async function read(...args: string[]): Promise<Answer> {
  const { stdout } = await promisify(execFile)(process.execPath, [HEAP, READER, ...args], LIMITS)
  return JSON.parse(stdout) as Answer
}

const vector = ([x, y, z]: Pos | NbtValue[]): Nbt => ({ x: x!, y: y!, z: z! })
const region = (size: Pos, block: string, position: NbtValue[] = [0, 0, 0], shownSize: NbtValue[] = size): Nbt => ({
  Position: vector(position),
  Size: vector(shownSize),
  BlockStatePalette: [{ Name: block }],
  BlockStates: new BigInt64Array(Math.ceil((size[0] * size[1] * size[2] * 2) / 64)),
})
const regions = (...list: Nbt[]): Buffer =>
  gzipSync(nbtFile({ Version: 6, MinecraftDataVersion: 5141, Regions: Object.fromEntries(list.map((one, index) => [`r${index}`, one])) }))
const spongeOf = (size: Pos, palette: Nbt, data = new Uint8Array(size[0] * size[1] * size[2])): Buffer =>
  gzipSync(nbtFile({ Version: 2, DataVersion: 5141, Width: size[0], Height: size[1], Length: size[2], Palette: palette, BlockData: data }))

/** A list with this many items that are all the same bytes. */
function listOf(type: number, count: number, item: number[]): Buffer {
  const head = Buffer.from([10, 0, 0, 9, 0, 1, 97, type, 0, 0, 0, 0])
  head.writeInt32BE(count, 8)
  return gzipSync(Buffer.concat([head, Buffer.alloc(count * item.length, Buffer.from(item)), Buffer.from([0])]))
}

const LARGE: Pos = [256, 255, 256]
const name = "n".repeat(60_000)
const deep = (levels: number): Nbt => (levels === 0 ? { Regions: 1 } : { [name]: deep(levels - 1) })

const CASES: Record<string, { bytes: () => Buffer; says: string | RegExp; longest?: number }> = {
  "a full Sponge box": { bytes: () => spongeOf(LARGE, { "minecraft:stone": 0 }), says: "more than 100000 blocks" },
  "a full Litematica region": { bytes: () => regions(region(LARGE, "minecraft:stone")), says: "more than 100000 blocks" },
  "regions that are full together": { bytes: () => regions(...[0, 1, 2, 3].map((x) => region([30, 32, 32], "minecraft:stone", [x * 30, 0, 0]))), says: "more than 100000 blocks" },
  "regions that are large together": { bytes: () => regions(...[0, 1, 2, 3].map(() => region([200, 200, 200], "minecraft:air"))), says: "at most 16777216 positions" },
  "a box of the largest numbers": { bytes: () => spongeOf([0xffff, 0xffff, 0xffff], { "minecraft:stone": 0 }, new Uint8Array(1)), says: "at most 16777216 positions" },
  "a structure of the largest numbers": {
    bytes: () => gzipSync(nbtFile({ DataVersion: 5141, size: [0x7fffffff, 0x7fffffff, 0x7fffffff], palette: [], blocks: [] })),
    says: "at most 16777216 positions",
  },
  "a region outside of any world": { bytes: () => regions(region([1, 1, 1], "minecraft:stone"), region([1, 1, 1], "minecraft:lever", [2_000_000_000, 0, 0])), says: "r1 > Position > x is not a whole number" },
  "a position with a fraction": { bytes: () => regions(region([1, 1, 1], "minecraft:stone", [{ double: 0.5 }, 0, 0])), says: "Position > x is not a whole number" },
  "a position that is no number": { bytes: () => regions(region([1, 1, 1], "minecraft:stone", [0, { double: NaN }, 0])), says: "Position > y is not a whole number" },
  "a size with a fraction": { bytes: () => regions(region([2, 1, 1], "minecraft:stone", [0, 0, 0], [{ double: 1.5 }, 1, 1])), says: "Size > x is not a whole number" },
  "an endless size": { bytes: () => regions(region([1, 1, 1], "minecraft:stone", [0, 0, 0], [1, 1, { double: Infinity }])), says: "Size > z is not a whole number" },
  "a long name around many values": {
    bytes: () => gzipSync(nbtFile({ [name]: Object.fromEntries(Array.from({ length: 20_000 }, (_, index) => [`${index}`, {}])) })),
    says: "not a schematic",
    longest: 1_500,
  },
  "an error inside of many long names": { bytes: () => gzipSync(nbtFile({ Regions: deep(300), Version: 6 })), says: /"n{64}"\.\.\. > .* is missing|cannot be read/ },
  "millions of empty compounds": { bytes: () => listOf(10, 4_000_000, [0]), says: "more than 1500000 values" },
  "as many small compounds as fit": { bytes: () => listOf(10, 740_000, [10, 0, 0, 0, 0]), says: "not a schematic" },
  "as many small lists as fit": { bytes: () => listOf(9, 740_000, [4, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1]), says: "not a schematic" },
  "a long state for every block": {
    bytes: () => spongeOf([100, 10, 100], { [`minecraft:stone[${Array.from({ length: 6_000 }, (_, index) => `p${index}=1`).join(",")}]`]: 0 }),
    says: "is not a block",
  },
  "a file that is mostly nothing": { bytes: () => gzipSync(Buffer.alloc(200 * 1024 * 1024)), says: "at most 32 MB" },
  "names that change the terminal": { bytes: () => spongeOf([1, 1, 1], { "\u009b31mstone[a]": 0 }), says: '"\\u009b31mstone" has a property that cannot be read' },
}

for (const [title, { bytes, says, longest = LONGEST }] of Object.entries(CASES)) {
  test.concurrent(`${title}: a message, soon and with little memory`, { timeout: 2 * TIMEOUT }, async () => {
    const { message, cpuMs, megabytes } = await read(write(bytes(), "nbt"))
    if (typeof says === "string") expect(message).toContain(says)
    else expect(message).toMatch(says)
    expect(message).toMatch(/^[\x20-\x7e]{1,600}$/)
    expect(cpuMs).toBeLessThan(longest)
    expect(megabytes).toBeLessThan(MOST_MEGABYTES)
  })
}

test.concurrent("the largest machine that is read stays small", { timeout: 2 * TIMEOUT }, async () => {
  const { message, cpuMs, megabytes } = await read(write(spongeOf([50, 40, 50], { "minecraft:stone": 0 }), "schem"))
  expect(message).toBe("fine")
  expect(cpuMs).toBeLessThan(LONGEST)
  expect(megabytes).toBeLessThan(MOST_MEGABYTES)
})

test.concurrent("random damage and large numbers end in a message or a machine", { timeout: 2 * TIMEOUT }, async () => {
  const { fine, slowest, megabytes } = await read(join(folder, "damaged.nbt"), "1", "1500")
  expect(fine).toBeGreaterThan(0)
  expect(slowest).toBeLessThan(LONGEST)
  expect(megabytes).toBeLessThan(MOST_MEGABYTES)
})

const lever = "lever[face=floor,facing=north,powered=false]"
const FAR = write(regions(region([1, 1, 1], "minecraft:stone"), region([1, 1, 1], "minecraft:lever", [29_999_999, 0, 0])), "litematic")
const LEVERS = write(sponge(3, cube(40, lever)), "schem")

function cube(edge: number, state: string): Blocks {
  const blocks: Blocks = {}
  for (let x = 0; x < edge; x++) for (let y = 0; y < edge; y++) for (let z = 0; z < edge; z++) blocks[`${x} ${y} ${z}`] = state
  return blocks
}

const METER = join(folder, "meter.mjs")
writeFileSync(
  METER,
  `import { appendFileSync } from "node:fs"
process.on("exit", () => {
  const { user, system } = process.cpuUsage()
  appendFileSync(process.env.CPU_TIMES, (user + system) / 1000 + " ")
})`,
)

// An engine that cannot start shows whether a command got as far as starting one.
const ENGINES = join(folder, "engines.json")
writeFileSync(ENGINES, JSON.stringify({ none: { server: ["./no-such-server"], player: ["./no-such-player"] } }))

async function mpt(...args: string[]) {
  const times = join(folder, `cpu-times-${files++}`)
  const env = { ...process.env, NODE_OPTIONS: `${HEAP} --import ${pathToFileURL(METER)}`, MPT_ENGINES: ENGINES, CPU_TIMES: times }
  const { status, text } = await new Promise<{ status: unknown; text: string }>((resolve) =>
    execFile(process.execPath, [CLI, ...args], { cwd: folder, env, ...LIMITS }, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, text: stdout + stderr })))
  const cpuMs = readFileSync(times, "utf8").trim().split(" ").reduce((sum, ms) => sum + Number(ms), 0)
  return { status, text, cpuMs }
}

const WAYS = {
  schematic: (path: string) => ["schematic", path],
  "schematic --test": (path: string) => ["schematic", path, "--test", "far", "--dir", folder],
  explore: (path: string) => ["explore", path, "-e", "none"],
  "live load": (path: string) => ["live", "load", path],
  view: (path: string) => ["view", path],
}

for (const [way, args] of Object.entries(WAYS)) {
  test.concurrent(`mpt ${way} refuses a lever at the end of the world`, { timeout: 2 * TIMEOUT }, async () => {
    const { status, text, cpuMs } = await mpt(...args(FAR))
    expect(text).toContain("the scene is too large: it has a block at 29999999 0 0")
    expect(text).not.toContain("no-such-server")
    expect(status).toBeGreaterThan(0)
    expect(cpuMs).toBeLessThan(2 * LONGEST)
  })
}

for (const way of ["schematic --test", "explore"] as const) {
  test.concurrent(`mpt ${way} does not look for a way to thousands of levers`, { timeout: 2 * TIMEOUT }, async () => {
    const { status, text, cpuMs } = await mpt(...WAYS[way](LEVERS))
    expect(status).toBeTypeOf("number")
    expect(text.length).toBeLessThan(10_000)
    expect(cpuMs).toBeLessThan(2 * LONGEST)
  })
}

test.concurrent("a structure far away is refused too", async () => {
  const { message } = await read(write(structure({ "0 0 0": "stone", "5000000 0 0": lever }), "nbt"))
  expect(message).toContain("the scene is too large")
})

function projectWithCube(size: Pos): Project {
  const project = new Project("empty")
  project.nodeOptions = HEAP
  writeFileSync(join(project.folder, "tests/cube.schem"), spongeOf(size, { "minecraft:stone": 0 }))
  return project
}

test.concurrent("many files in one scene are counted together, before they take the memory", { timeout: 2 * TIMEOUT }, async () => {
  const project = projectWithCube([50, 40, 50])
  project.write(
    "many.test.ts",
    `test("many", async ({ scene }) => {
  for (const x of [-49, 1]) for (const z of [-49, 1]) for (let y = -128; y < 232; y += 40) await scene.load("cube.schem", { at: \`\${x} \${y} \${z}\` })
})
test("one more", async ({ scene }) => {
  await scene.load("cube.schem")
  await scene.place({ "0 0 0": "glass", "0 40 0": "stone" })
})`,
  )
  const { code, text } = await project.mpt("explore", "tests/many.test.ts", "-e", "correct")
  expect(text).toContain("setup-failed: the scene is too large: it would have 200000 blocks, and everything in it together may have at most 100000")
  expect(text).toContain("it would have 100001 blocks")
  expect(code).toBe(1)
})

test.concurrent("a file on the same place again counts once", { timeout: 2 * TIMEOUT }, async () => {
  const project = projectWithCube([50, 24, 50])
  project.write(
    "twice.test.ts",
    `test("twice", async ({ scene, step }) => {
  await scene.load("cube.schem")
  await scene.load("cube.schem")
  await scene.place({ "0 0 0": "stone" })
  await step(1)
})`,
  )
  expect(await project.mpt("explore", "tests/twice.test.ts", "-e", "correct")).toMatchObject({ code: 0, text: expect.stringContaining("1 explored") })
})
