import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"
import { expectedPath, readExpected } from "../expected.ts"
import { matrix } from "../matrix.ts"
import { describedEngines, ENGINES, readDescription } from "./describe.ts"
import { nbtFile } from "./nbt.ts"
import { changedBlocks, Frames, packet, packPosition, readVarInt, text, unpackPosition, varInt } from "./packets.ts"
import { Changes } from "./proxy.ts"
import { fingerprint, requireTrust, trustPath } from "./trust.ts"

test("numbers survive the way through a packet", () => {
  for (const value of [0, 1, 127, 128, 300, 2_097_151, 2_147_483_647]) {
    expect(readVarInt(varInt(value))).toEqual({ value, end: varInt(value).length })
  }
})

test("a stream is cut into the same packets wherever it is split", () => {
  const stream = Buffer.concat([packet(5, text("first")), packet(300), packet(7, text("x".repeat(200)))])
  for (let split = 0; split <= stream.length; split++) {
    const frames = new Frames()
    const read = [stream.subarray(0, split), stream.subarray(split)].flatMap((part) => frames.read(part))
    expect(read.map(({ id }) => id)).toEqual([5, 300, 7])
    expect(Buffer.concat(read.map(({ bytes }) => bytes))).toEqual(stream)
    expect(read[0]!.content).toEqual(text("first"))
  }
})

test("negative positions are packed like the game does", () => {
  expect(packPosition([0, 0, 0])).toBe(0n)
  expect(packPosition([1, 2, 3])).toBe((1n << 38n) | (3n << 12n) | 2n)
  expect(packPosition([-1, -1, -1])).toBe(-1n)
})

test("changed blocks are read from packets for one block and for a section", () => {
  for (const at of [[0, 64, 0], [-1, -64, 31], [30_000_000, 319, -30_000_000]] as const) expect(unpackPosition(packPosition([...at]))).toEqual(at)
  const section = Buffer.alloc(8)
  section.writeBigInt64BE((-2n << 42n) | (3n << 20n) | 4n)
  const changes = [(9000 << 12) | 0x123, 0x00f].map(varInt)
  expect(changedBlocks(Buffer.concat([section, varInt(2), ...changes]))).toEqual([[-31, 67, 50], [-32, 79, 48]])
})

test("a reset knows the box of all changes in each section", () => {
  const changes = new Changes()
  for (const pos of [[1, 65, 2], [3, 64, 1], [-1, 64, 0]] as const) changes.add([...pos])
  expect(changes.boxes).toEqual([{ from: [1, 64, 1], to: [3, 65, 2] }, { from: [-1, 64, 0], to: [-1, 64, 0] }])
  expect(changes.sections[1]).toEqual({ from: [-16, 64, 0], to: [-1, 79, 15] })
})

test("a settings file has the shape of NBT", () => {
  expect(nbtFile({ a: 1, b: true }).toString("hex")).toBe("0a0000" + "03000161" + "00000001" + "01000162" + "01" + "00")
})

test("every engine file is complete and pinned", () => {
  const files = readdirSync(ENGINES).filter((file) => file.endsWith(".json"))
  expect(files.length).toBeGreaterThan(0)
  for (const file of files) {
    const { about, version, minecraft, start, ready, eula, downloads = [] } = readDescription(join(ENGINES, file))
    expect({ about, version, minecraft, ready, program: start[0], eula: typeof eula }, file).toEqual({
      about: expect.any(String),
      version: expect.any(String),
      minecraft: expect.any(String),
      ready: expect.any(String),
      program: expect.any(String),
      eula: "boolean",
    })
    for (const download of downloads) expect(download.sha256 ?? download.sha1, `${file}: ${download.url}`).toMatch(/^[0-9a-f]{40,64}$/)
  }
  const reachable = Object.fromEntries(describedEngines([], { command: [], doing: "" }).map(({ name, withoutDriver = false }) => [name, !withoutDriver]))
  expect(reachable).toMatchObject({ paper: false, pumpkin: true })
})

test("a plugin is built against the commit that its server was built from", () => {
  const { plugin } = readDescription(join(ENGINES, "pumpkin.json"))
  const read = (name: string): string => readFileSync(join(ENGINES, plugin!.folder, name), "utf8")
  expect(read("Cargo.toml")).toContain(`rev = "${plugin!.commit}"`)
  expect(read("Cargo.lock")).toContain(`#${plugin!.commit}"`)
})

test("a download that is not the pinned one is refused in one sentence", () => {
  const home = mkdtempSync(join(tmpdir(), "mpt-prepare-"))
  try {
    const [newer, description] = [join(home, "server"), join(home, "nightly.json")]
    writeFileSync(newer, "a newer build")
    writeFileSync(description, JSON.stringify({ version: "of-monday", downloads: [{ url: `file://${newer}`, to: "server", sha256: "0".repeat(64) }] }))
    const prepare = fileURLToPath(new URL("prepare.ts", import.meta.url))
    const { status, stderr } = spawnSync("node", [prepare, description], { encoding: "utf8", env: { ...process.env, MPT_CACHE: join(home, "cache") } })
    expect(status).toBe(1)
    expect(stderr.trim().split("\n")).toEqual([expect.stringMatching(/^downloading file:/), expect.stringMatching(/is not the build "of-monday" that nightly\.json pins, so MPT does not run it/)])
    expect(readdirSync(join(home, "cache"))).toEqual([])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test("the table has one line for each test", () => {
  const run = (name: string, engine: string, outcome: "pass" | "fail") => ({ file: "a", name: `${name} [${engine}]`, report: { outcome, engine, runFile: "" } })
  expect(matrix([run("one", "x", "pass"), run("one", "y", "fail"), run("two", "x", "pass"), run("two", "y", "pass")])).toBe(
    ["      x       y", "one   pass    fail", "two   pass    pass", "pass  2 of 2  1 of 2"].join("\n"),
  )
})

test("only what vanilla has proven counts without a driver", () => {
  const folder = mkdtempSync(join(tmpdir(), "mpt-trust-"))
  const file = join(folder, "a.test.ts")
  const record = (state: string) =>
    writeFileSync(expectedPath(file), `test one\nfrom vanilla 1, minecraft 1\nscene\n  0 0 0  stone\nseen by Tester\n  tick 2  0 0 0  ${state}\n`)
  const trust = (verdict: object) => writeFileSync(trustPath(folder), JSON.stringify({ tests: { "a.test.ts": { one: verdict } } }))
  const check = () => requireTrust({ file, name: "one" }, "paper")
  try {
    record("air")
    expect(check).toThrow("has not been verified without the MPT driver")
    const expected = fingerprint(readExpected(expectedPath(file)).get("one")!)
    trust({ expected, needsDriver: "pistons" })
    expect(check).toThrow("needs the MPT driver")
    trust({ expected })
    expect(check).not.toThrow()
    record("dirt")
    expect(check).toThrow("recorded again")
  } finally {
    rmSync(folder, { recursive: true })
  }
})
