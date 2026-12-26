import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { Captures } from "./captures.ts"
import { until } from "./fake/project.ts"
import type { RunProgress } from "./runner.ts"

const TEST = "a lever"
const request = { file: "lever.test.ts", name: TEST, engine: "papercut", player: "Tester" }

/** Answers like `mpt/proxy`, and writes down what it was asked. */
const PROXY = `
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
const [command, ...args] = process.argv.slice(2)
const home = process.env.MPT_CAPTURES
appendFileSync(home + "/asked", JSON.stringify([command, ...args]) + "\\n")
if (command === "captures") for (const name of readdirSync(home + "/" + args[0])) if (name.endsWith(".raw")) writeFileSync(home + "/" + args[0] + "/" + name.replace("raw", "jsonl"), LINES)
if (command === "list") console.log('{"n":7,"us":1,"dir":"s>c","phase":"play","name":"block_update","size":4,"tick":2,"text":"pos=[1,2,3]"}')
if (command === "show") console.log('{"n":7,"hex":"00ff"}')
if (command === "compare") {
  if (args[0].endsWith("-broken")) { console.error("decoding\\nerror: no such test"); process.exit(2) }
  console.log(JSON.stringify({ a: { capture: args[0] + "/1" }, b: { capture: args[1] + "/1" }, differences: [{ kind: "extra", a: null, b: { n: 7 }, details: [], more: 0 }] }))
  process.exit(1)
}
if (command === "explore") {
  if (args.includes("slow")) {
    const folder = home + "/" + args.at(-1).replace("-recorded", "")
    mkdirSync(folder)
    writeFileSync(folder + "/1.raw", "")
    writeFileSync(folder + "/tests", JSON.stringify({ at: Date.now(), test: "slow" }) + "\\n")
    // It plays until the test has heard of it.
    const playing = setInterval(() => existsSync(folder + "/heard") && clearInterval(playing), 10)
  } else if (args.includes("hangs")) setInterval(() => {}, 1000)
  else if (args.includes("breaks")) { console.error("the server did not start"); process.exit(2) }
}
`

const line = (value: object) => `${JSON.stringify(value)}\n`
const hello = (name: string) => line({ n: 1, us: 0, dir: "c>s", phase: "login", name: "hello", data: { name } })
const LINES = `${line({ format: 1 })}${hello("Tester")}${line({ n: 7, us: 1, dir: "s>c", phase: "play", name: "block_update", data: { pos: [1, 2, 3] } })}${line({ end: 9, packets: 2 })}`

let home: string
let captures: Captures

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "mpt-captures-"))
  writeFileSync(join(home, "proxy.mjs"), PROXY.replace("LINES", JSON.stringify(LINES)))
  writeFileSync(join(home, "engines.json"), JSON.stringify({ "vanilla-recorded": {}, "papercut-recorded": {} }))
  writeFileSync(join(home, "asked"), "")
  captures = new Captures({ home, proxy: [process.execPath, join(home, "proxy.mjs")], engines: join(home, "engines.json"), project: home })
})

afterEach(() => rmSync(home, { recursive: true }))

function capture(name: string, at: number, lines = LINES, tests = [TEST]) {
  mkdirSync(join(home, name))
  writeFileSync(join(home, name, "1.raw"), "")
  writeFileSync(join(home, name, "1.jsonl"), lines)
  writeFileSync(join(home, name, "tests"), tests.map((test) => line({ at, test })).join(""))
}

const asked = () => readFileSync(join(home, "asked"), "utf8").split("\n").filter(Boolean).map((each) => JSON.parse(each) as string[])

test("without a recording it says what one would run", async () => {
  expect(await captures.network(request)).toEqual({ state: "none", record: ["papercut", "vanilla"] })
  capture("vanilla", 5)
  capture("papercut", 5, LINES, ["another test"])
  expect(await captures.network(request)).toEqual({ state: "none", record: ["papercut"] })
  expect(await captures.network({ ...request, engine: "paper" })).toEqual({ state: "none", record: [] })
  expect(asked()).toEqual([])
})

test("the newest recording of the test is compared with the newest of vanilla, once", async () => {
  capture("papercut", 5)
  capture("papercut-before", 9)
  capture("vanilla-early", 3)
  capture("vanilla", 4)
  const network = await captures.network(request)
  expect(network).toMatchObject({
    state: "ready", record: ["papercut"], capture: "papercut-before/1", recorded: 9,
    packets: [{ n: 7, tick: 2, name: "block_update" }],
    comparison: { reference: "vanilla", capture: "vanilla/1", recorded: 4, differences: [{ kind: "extra", b: { n: 7 } }] },
  })
  expect(await captures.network(request)).toEqual(network)
  const chosen = ["--test", TEST, "--player", "Tester", "--json"]
  expect(asked().sort()).toEqual([["compare", "vanilla", "papercut-before", ...chosen], ["list", "papercut-before", ...chosen, "--brief", "--limit", "1000000000"]])
  // A new recording takes the plain name, and the old one gets the time.
  renameSync(join(home, "vanilla"), join(home, "vanilla-old"))
  expect(await captures.network(request)).toMatchObject({ comparison: { capture: "vanilla-old/1" } })
})

test("packets without a decoder's end are decoded before anything else asks for them", async () => {
  capture("papercut", 5, "")
  expect(await captures.network({ ...request, engine: "papercut-recorded" })).toMatchObject({ state: "ready", capture: "papercut/1", record: ["papercut", "vanilla"] })
  expect(asked().map(([command]) => command)).toEqual(["captures", "list"])
})

test("a comparison that does not work leaves the packets", async () => {
  capture("papercut", 5)
  capture("vanilla-broken", 5)
  expect(await captures.network(request)).toMatchObject({ state: "ready", packets: [{ n: 7 }], comparison: { error: "no such test" } })
})

test("a proxy that does not start says why, although it ends like one that found differences", async () => {
  const launcher = "Error: Could not find or load main class mpt.proxy.Main"
  writeFileSync(join(home, "proxy.mjs"), `console.error(${JSON.stringify(launcher)}); process.exit(1)`)
  capture("papercut", 5)
  await expect(captures.network(request)).rejects.toThrow(launcher)
  await expect(captures.bytes("papercut/1", 7)).rejects.toThrow(launcher)
  writeFileSync(join(home, "proxy.mjs"), PROXY.replace("LINES", JSON.stringify(LINES)).replace('if (command === "compare") {', `$&\nconsole.error(${JSON.stringify(launcher)}); process.exit(1)`))
  capture("vanilla", 5)
  expect(await captures.network(request)).toMatchObject({ state: "ready", packets: [{ n: 7 }], comparison: { error: launcher } })
})

test("gives one packet and its bytes, and never leaves the folder", async () => {
  capture("papercut", 5)
  expect(JSON.parse((await captures.packet("papercut/1", 7))!)).toMatchObject({ n: 7, data: { pos: [1, 2, 3] } })
  expect(await captures.packet("papercut/1", 70)).toBeUndefined()
  expect(await captures.bytes("papercut/1", 7)).toBe("00ff")
  for (const bad of ["../papercut/1", "papercut", "/etc/1", "papercut/1/../1", "-x/1"]) {
    await expect(captures.packet(bad, 7)).rejects.toThrow("is not a capture")
    await expect(captures.bytes(bad, 7)).rejects.toThrow("is not a capture")
  }
})

const recordAll = (name: string, signal = new AbortController().signal) => Array.fromAsync(captures.record({ ...request, name }, signal)) as Promise<RunProgress[]>

test("asks the proxy only about captures in its folder", async () => {
  for (const missing of ["src/1", "papercut/1"]) {
    await expect(captures.packet(missing, 7)).rejects.toThrow(`there is no capture ${missing}`)
    await expect(captures.bytes(missing, 7)).rejects.toThrow(`there is no capture ${missing}`)
  }
  expect(asked()).toEqual([])
})

test("knows which engines it can record", async () => {
  expect(await Promise.all(["papercut", "papercut-recorded", "vanilla", "paper", "toString", ""].map((engine) => captures.records(engine)))).toEqual([true, true, true, false, false, false])
})

const phasesOf = (all: RunProgress[]) => all.flatMap((each) => (each.kind === "phase" ? [each.name] : []))
const recordedOn = () => asked().filter(([command]) => command === "explore").map((all) => all.at(-1))

test("records on the engine, and then on vanilla when that is missing", async () => {
  const first = await recordAll(TEST)
  expect([first.at(0)?.kind, first.at(-1)?.kind]).toEqual(["started", "finished"])
  expect(phasesOf(first).filter((name) => !name.startsWith("Running"))).toEqual([
    "Starting papercut behind the proxy", "Reading the packets of papercut", "Starting vanilla behind the proxy", "Reading the packets of vanilla",
  ])
  expect(asked()[0]).toEqual(["explore", join(home, "lever.test.ts"), "-t", TEST, "-e", "papercut-recorded"])
  capture("vanilla", 5)
  await recordAll(TEST)
  expect(recordedOn()).toEqual(["papercut-recorded", "vanilla-recorded", "papercut-recorded"])
})

test("a recording of vanilla in another version is not used", async () => {
  const of = (version: string) => LINES.replace('"format":1', `"format":1,"minecraft":"${version}"`)
  capture("papercut", 5, of("2.0"))
  capture("vanilla", 9, of("1.0"))
  expect(await captures.network(request)).toMatchObject({ state: "ready", record: ["papercut", "vanilla"] })
  expect(await captures.network(request)).not.toHaveProperty("comparison")
  await recordAll(TEST)
  expect(recordedOn()).toEqual(["papercut-recorded", "vanilla-recorded"])
  capture("vanilla-2", 3, of("2.0"))
  expect(await captures.network(request)).toMatchObject({ record: ["papercut"], comparison: { capture: "vanilla-2/1" } })
})

test("the packets of the engine can be read while vanilla is recorded", async () => {
  const seen: unknown[] = []
  for await (const progress of captures.record({ ...request, name: "slow" }, new AbortController().signal)) {
    if (progress.kind !== "phase") continue
    seen.push([progress.name, (await captures.network({ ...request, name: "slow" })).state])
    const playing = /^Running the test on (.*)/.exec(progress.name)
    if (playing) writeFileSync(join(home, playing[1]!, "heard"), "")
  }
  expect(seen).toEqual([
    ["Starting papercut behind the proxy", "none"], ["Running the test on papercut", "none"], ["Reading the packets of papercut", "ready"],
    ["Starting vanilla behind the proxy", "ready"], ["Running the test on vanilla", "ready"], ["Reading the packets of vanilla", "ready"],
  ])
  expect(asked().filter(([command]) => command === "captures").map(([, name]) => name).sort()).toEqual(["papercut", "vanilla"])
  expect(await captures.network({ ...request, name: "slow" })).toMatchObject({ comparison: { reference: "vanilla" } })
})

test("a recording that breaks says why, and one that hangs can be stopped", async () => {
  await expect(recordAll("breaks")).rejects.toThrow("the server did not start")
  await expect(Array.fromAsync(captures.record({ ...request, engine: "paper" }, new AbortController().signal))).rejects.toThrow("nothing records")
  const stop = new AbortController()
  const hanging = recordAll("hangs", stop.signal)
  expect(await until(() => asked().length === 2)).toBe(true)
  stop.abort()
  expect((await hanging).map(({ kind }) => kind)).toEqual(["started", "phase"])
})
