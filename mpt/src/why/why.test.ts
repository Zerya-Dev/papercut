import { readFileSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import type { RunFile } from "../protocol.ts"
import { Project, removeProjects } from "../fake/project.ts"
import { explain } from "./difference.ts"
import type { Answer } from "./why.ts"

const RECORDING = {
  file: "{workdir}/ready.json.rec",
  questions: [["echo", "asked about", "{place}", "at", "{origin}", "so", "{world}", "in", "{tick}"], ["tail", "-n", "2", "{recording}"]],
  more: [["cat", "{recording}"]],
}

let project: Project

beforeAll(async () => {
  project = new Project()
  project.engine("recording", "wrong", { recording: RECORDING })
  project.engine("silent", "wrong", { recording: { file: "{workdir}/nothing", questions: [] } })
  await project.mpt("record", "-e", "reference")
}, 60_000)

afterAll(removeProjects)

const why = (project: Project, name: string, engine: string, ...args: string[]) => project.mpt("why", name, "-e", engine, "--dir", "tests", ...args)

const section = (text: string, title: string): string[] => {
  const lines = text.split("\n")
  const start = lines.findIndex((line) => line.startsWith(title))
  return start < 0 ? [] : lines.slice(start, lines.indexOf("", start) < 0 ? undefined : lines.indexOf("", start))
}

test("says what differs, what came before it, what the server did, and what else fails like this", async () => {
  await project.mpt("test", "redstone", "-e", "recording")
  const { code, text } = await why(project, "a lever turns", "recording")
  expect(code).toBe(0)
  expect(text).toMatch(/^fail: a lever turns a lamp on and off \(tests\/redstone\.test\.ts\) on recording\n/)
  expect(section(text, "first difference")).toEqual([
    "first difference: tick 9, 1 0 0",
    "  expected  no change, still redstone_lamp[lit=true] (redstone_lamp[lit=false] at tick 11)",
    "  got       redstone_lamp[lit=false]",
    "  so        the change comes 2 ticks early",
    "  after     Tester: use 0 1 0, up, from tick 7 on (tests/redstone.test.ts:7)",
    "  after     step 10, from tick 7 on (tests/redstone.test.ts:8)",
    "  beside it west stone",
  ])
  expect(section(text, "changes around it")).toEqual([
    "changes around it",
    "  tick  block         expected                         got",
    "  2     1 0 0 itself  redstone_lamp lit false -> true  the same",
    "  2     0 1 0         lever powered false -> true      the same",
    "  7     0 1 0         lever powered true -> false      the same",
    "  9     1 0 0 itself  -                                redstone_lamp lit true -> false",
  ])
  const recording = join(project.folder, ".mpt/runs/tests/redstone/a-lever-turns-a-lamp-on-and-off.recording.rec")
  expect(section(text, "what recording did there")).toEqual([
    "what recording did there, from a recording of the same actions",
    "  asked about 1 0 0 at 1 64 1 so 2 64 1 in 9",
    "  step",
    "  step",
    `  $ cat ${recording}`,
  ])
  expect(section(text, "1 more failing test")).toEqual([
    "1 more failing test starts with the same: redstone_lamp lit, and in 1 of them the change comes 2 ticks early",
    "  a repeater delays a signal by its setting",
    '  others start with check "ticks from lever to lamp" (1)',
  ])
  expect(text).toContain("mpt replay .mpt/runs/tests/redstone/a-lever-turns-a-lamp-on-and-off.recording.json -e ")
  expect(text.split("\n").length).toBeLessThanOrEqual(42)
  expect(readFileSync(recording, "utf8")).toMatch(/^hello\n/)
}, 60_000)

test.concurrent("runs a test first if there is no run of it, and gives data with --json", async () => {
  const { code, text } = await why(project, "a lever turns", "wrong", "--json")
  expect(code).toBe(0)
  const answer = JSON.parse(text) as Answer
  expect(answer).toMatchObject({
    engine: "wrong",
    outcome: "fail",
    ranBecause: "there was no run of it",
    difference: { tick: 9, pos: [1, 0, 0], kind: "redstone_lamp lit", wrong: "the change comes 2 ticks early", blocks: 1 },
  })
  expect(answer).not.toHaveProperty("inside")
})

test.concurrent("a run that is older than the server's code or the test does not count", async () => {
  const project = new Project()
  writeFileSync(join(project.folder, "server.src"), "")
  project.engine("watched", "wrong", { watch: [join(project.folder, "*.src")] })
  await project.mpt("record", "redstone", "-e", "reference", "-t", "a lever turns")
  const ranBecause = async () => (JSON.parse((await why(project, "a lever turns", "watched", "--json")).text) as Answer).ranBecause
  expect(await ranBecause()).toBe("there was no run of it")
  expect(await ranBecause()).toBeUndefined()
  for (const changed of ["server.src", "tests/redstone.test.ts", "tests/redstone.expected"]) {
    utimesSync(join(project.folder, changed), new Date(), new Date())
    expect(await ranBecause(), changed).toBe("the last run was older than the code or the test")
  }
}, 60_000)

test.concurrent("a test that passes is one line", async () => {
  await project.mpt("test", "blocks", "-e", "correct")
  const { code, text } = await why(project, "a player places a block", "correct")
  expect({ code, text: text.trim() }).toEqual({ code: 0, text: "pass: a player places a block and breaks it (tests/blocks.test.ts) on correct" })
})

test.concurrent("says what an outcome without a comparison means", async () => {
  const project = new Project()
  await project.mpt("record", "blocks", "-e", "reference")
  writeFileSync(join(project.folder, "gaps.txt"), "blocks.test.ts > a player places a block and breaks it\n")
  project.engine("inexact", "unsupported", { unsupported: "gaps.txt" })
  const name = "a player places"
  expect((await why(project, name, "inexact")).text).toMatch(/unsupported: a player .*\n.*this is not a wrong result.*gaps\.txt lists it\n {2}fake-unsupported cannot step tick by tick/)
  expect((await why(project, "two players", "inexact")).text).toContain("gaps.txt does not list it, so the suite is red")
  expect((await why(project, name, "nothing")).text).toMatch(/setup-failed: .*\n.*the scene was not as the test placed it.*\n {2}1 of 1 blocks wrong/)
  const crash = (await why(project, name, "crash")).text
  expect(crash).toMatch(/error: .*\n.*no result: the run stopped with an error/)
  expect(section(crash, "the last output")).toContain("  fake server: segmentation fault")
}, 60_000)

test.concurrent("a flaky test is explained by one of its failing runs", async () => {
  const project = new Project()
  await project.mpt("record", "redstone", "-e", "reference", "-t", "a lever turns")
  await project.mpt("test", "redstone", "-e", "wrong", "-t", "a lever turns")
  const path = join(project.folder, ".mpt/runs/tests/redstone/a-lever-turns-a-lamp-on-and-off.wrong.json")
  const file = JSON.parse(readFileSync(path, "utf8")) as RunFile
  writeFileSync(path, JSON.stringify({ ...file, outcome: "flaky", reason: "1 pass, 1 fail in 2 runs" }))
  const { text } = await why(project, "a lever turns", "wrong")
  expect(text).toMatch(/^flaky: .*\n.*different results on one running server.*\n {2}1 pass, 1 fail in 2 runs\n/)
  expect(text).toContain("first difference: tick 9, 1 0 0")
  expect(text).toContain("--repeat 20")
}, 60_000)

test.concurrent("goes on without a recording that cannot be read", async () => {
  const { code, text } = await why(project, "a lever turns", "silent")
  expect(code).toBe(0)
  expect(text).toMatch(/note: there is no recording: ENOENT/)
  expect(text).toContain("next\n")
})

test.concurrent("a name that fits nothing, or no name, is an error", async () => {
  expect(await why(project, "no such test", "correct")).toMatchObject({ code: 2, text: expect.stringContaining('no test in tests has "no such test" in its name') })
  expect(await project.mpt("why")).toMatchObject({ code: 2, text: expect.stringContaining("name a test") })
})

const lamp = (lit: boolean) => `redstone_lamp[lit=${lit}]`
const block = (tick: number, x: number, state: string) => ({ tick, kind: "block" as const, pos: [x, 0, 0] as [number, number, number], state })

function runWith(expected: RunFile["observed"][string], got: RunFile["observed"][string], where: string, tick: number): RunFile {
  return {
    format: 1, test: { file: "a.test.ts", name: "a" }, outcome: "fail", origin: [1, 64, 1], lastTick: 20, operations: [], checks: [],
    engine: { protocol: 1, engine: "a", engineVersion: "1", minecraft: "1", capabilities: [], extensions: [] },
    scene: [0, 1, 5].map((x) => ({ pos: [x, 0, 0], state: lamp(false) })),
    observed: { Alex: [], Sam: got },
    comparison: { equal: false, expected: { Alex: [], Sam: expected }, first: { tick, where, expected: "", actual: "" } },
  }
}

test("tells a late, a missing, an extra and a wrong change apart", () => {
  const wrong = (expected: number[], got: number[], tick: number) => {
    const changes = (ticks: number[]) => ticks.map((tick, index) => block(tick, 0, lamp(index % 2 === 0)))
    return explain(runWith(changes(expected), changes(got), "0 0 0 seen by Sam", tick))?.wrong
  }
  expect(wrong([3], [4], 3)).toBe("the change comes 1 tick late")
  expect(wrong([3], [], 3)).toBe("the change does not come in this run")
  expect(wrong([], [3], 3)).toBe("the change should not come at all")
  expect(wrong([7], [3], 3)).toBe("the change comes 4 ticks early")
  const other = explain(runWith([block(3, 0, lamp(true))], [block(3, 0, "stone")], "0 0 0 seen by Sam", 3))
  expect(other).toMatchObject({ kind: "redstone_lamp or stone", wrong: "it changes in the right tick, into the wrong state" })
})

test("shows what differs far away in the same tick, but not what is the same there", () => {
  const near = [block(2, 0, lamp(true)), block(3, 1, lamp(true)), block(4, 0, lamp(false))]
  const run = runWith([...near, block(5, 0, lamp(true)), block(5, 5, lamp(true))], near, "0 0 0 seen by Sam", 5)
  expect(explain(run)?.rows.map(({ tick, where }) => `${tick}: ${where}`)).toEqual(["2: 0 0 0 itself", "3: 1 0 0 east", "4: 0 0 0 itself", "5: 0 0 0 itself", "5: 5 0 0"])
  const far = [...near, block(5, 5, lamp(true))]
  expect(explain(runWith([...far, block(5, 0, lamp(true))], far, "0 0 0 seen by Sam", 5))?.rows.at(-1)?.where).toBe("0 0 0 itself")
})
