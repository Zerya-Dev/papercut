import { describe, expect, test } from "vitest"
import type { RunFile } from "../../src/protocol.ts"
import type { RunEntry } from "../shared/api.ts"
import { advance, type Job } from "../shared/job.ts"
import { parseRunFile, summarize } from "../shared/run-file.ts"
import { fixtureRuns, runId } from "../fixtures/runs.ts"
import { placeFor, readAddress, writeAddress } from "../src/address.ts"
import { catalog, codeOf, isOld, type Run, runToOpen, stateOf } from "../src/model/catalog.ts"
import { NO_FILTER } from "../src/model/list.ts"
import { openRun } from "../src/model/opened.ts"
import { contrast } from "../src/model/block.ts"

const entries: RunEntry[] = fixtureRuns.map((run, index) => ({ id: runId(run), modified: index, ...summarize(run) }))
const lever = { file: "redstone.test.ts", name: "lever powers a lamp" }
const tests = { runner: true as const, engines: ["papercut", "vanilla"], tests: [lever, { file: "new.test.ts", name: "never run" }] }

describe("the catalog", () => {
  const list = catalog(tests, [...entries, { id: "x.json", modified: 0, broken: "why" }])

  test("joins tests that can run with runs that exist", () => {
    expect(list.tests.map(({ name, listed, runs }) => [name, listed, runs.length])).toEqual(expect.arrayContaining([[lever.name, true, 3], ["never run", true, 0]]))
    expect(list.gone).not.toHaveLength(0)
    expect(list.engines).toEqual(["papercut", "vanilla", "demo-engine"])
    expect(list.broken).toHaveLength(1)
    expect(list.find(lever)?.runs).toHaveLength(3)
  })

  test("knows no engines that MPT uses for itself", () => {
    const run = (engine: string) => ({ ...entries[0]!, id: engine, engine }) as RunEntry
    const { engines, find } = catalog({ ...tests, engines: [...tests.engines, "vanilla-commands"], internal: ["vanilla-commands"] }, [...entries, run("papercut-recorded"), run("vanilla-commands")])
    expect(engines).toEqual(list.engines)
    expect(find(lever)!.runs.map(({ engine }) => engine)).not.toContain("papercut-recorded")
  })

  test("a test that was only recorded behind the proxy counts for its server", () => {
    const { engines, tests: found } = catalog({ runner: false }, [{ ...entries[0]!, id: "r", engine: "papercut-recorded" } as RunEntry])
    expect(engines).toEqual(["papercut"])
    expect(found[0]!.runs[0]).toMatchObject({ id: "r", engine: "papercut" })
  })

  test("the results of tests that got another name stand apart", () => {
    const renamed = { ...tests, tests: [{ file: lever.file, name: "lever: powers a lamp" }] }
    const { tests: found, gone, find } = catalog(renamed, entries)
    expect(gone.map(({ name }) => name)).toContain(lever.name)
    expect(found.map(({ name }) => name)).not.toContain(lever.name)
    expect(find(lever)?.runs).toHaveLength(3)
  })

  test("the results of a removed test file stand apart, and those of other scenes do not", () => {
    const run = (file: string) => ({ ...entries[0]!, id: file, file, name: file }) as RunEntry
    const scenes = ["door.schem", "elsewhere/own.test.ts"]
    const { tests: found, gone } = catalog(tests, ["removed.test.ts", ...scenes].map(run))
    expect(gone.map(({ file }) => file)).toEqual(["removed.test.ts"])
    expect(found.filter(({ listed }) => !listed).map(({ file }) => file)).toEqual(scenes)
  })

  test("a run that is going on hides the old result, only on its engine", () => {
    const job: Job = { id: 1, request: { engine: "papercut" }, status: "running", tests: [{ ...lever, state: "running" }], log: [], began: 0, phases: [], earlier: [] }
    const node = list.find(lever)!
    expect(stateOf(node, "papercut", job)).toBe("running")
    expect(stateOf(node, "vanilla", job)).toBe("recorded")
    expect(stateOf(node, "papercut", { ...job, status: "stopped" })).toBe("fail")
  })

  test("a result from before the commit is old, but not one that is made right now", () => {
    const run = { ...entries[0]!, ...lever, engine: "papercut", date: 1000 } as RunEntry
    const node = catalog(tests, [run]).find(lever)!
    const at = (made: number) => ({ hash: "abc", made, isDirty: false })
    expect([isOld(node, "papercut", null, at(1001)), isOld(node, "papercut", null, at(999)), isOld(node, "papercut", null, undefined), isOld(node, "vanilla", null, at(1001))]).toEqual([true, false, false, false])
    const job: Job = { id: 1, request: { engine: "papercut" }, status: "running", tests: [{ ...lever, state: "running" }], log: [], began: 0, phases: [], earlier: [] }
    expect(isOld(node, "papercut", job, at(1001))).toBe(false)
    expect(codeOf({ commit: at(1), runs: at(2) })?.made).toBe(2)
  })

  test("opens the first engine that could run the test, and a wanted one only if it could", () => {
    const run = (engine: string, outcome: Run["outcome"]) => ({ ...entries[0]!, id: engine, engine, outcome }) as Run
    const engines = ["papercut", "vanilla", "pumpkin"]
    const runs = [run("pumpkin", "unsupported"), run("vanilla", "pass"), run("papercut", "pass")]
    expect(runToOpen({ runs }, engines)?.engine).toBe("papercut")
    expect(runToOpen({ runs }, engines, "vanilla")?.engine).toBe("vanilla")
    expect(runToOpen({ runs }, engines, "pumpkin")?.engine).toBe("papercut")
    expect(runToOpen({ runs: [runs[0]!, runs[1]!, run("papercut", "unsupported")] }, engines)?.engine).toBe("vanilla")
    expect(runToOpen({ runs: [run("papercut", "unsupported")] }, engines)?.outcome).toBe("unsupported")
    expect(runToOpen({ runs: [run("elsewhere", "pass")] }, engines)?.engine).toBe("elsewhere")
    expect(runToOpen({ runs: [] }, engines)).toBeUndefined()
  })
})

test("a job follows its progress and ignores updates of another one", () => {
  const start: Job = { id: 2, request: { engine: "papercut" }, status: "running", tests: [], log: [], began: 0, phases: [], earlier: [] }
  const job = [
    { id: 2, at: 5, kind: "progress" as const, progress: { kind: "queued" as const, tests: [lever] } },
    { id: 1, at: 5, kind: "end" as const, status: "broken" as const },
    { id: 2, at: 6, kind: "progress" as const, progress: { kind: "finished" as const, test: lever, outcome: "fail" as const, reason: "no" } },
    { id: 2, at: 7, kind: "end" as const, status: "done" as const },
  ].reduce(advance, start)
  expect(job).toMatchObject({ status: "done", tests: [{ ...lever, state: "fail", reason: "no" }] })
  const cutShort = advance({ ...start, tests: [{ ...lever, state: "queued" }] }, { id: 2, at: 0, kind: "end", status: "stopped" })
  expect(cutShort.tests).toEqual([])
})

test("an address survives a round trip", () => {
  const filter = { text: "slime & honey", kinds: new Set(["failed", "changed"] as const) }
  const address = { run: "a b/ü&x.json", view: "servers", tick: 12, isRecording: true, main: "vanilla", others: ["papercut", "a, b"], compared: "pumpkin", player: "Sam", block: "-1 2 3", filter } as const
  expect(readAddress(writeAddress(address))).toEqual(address)
  expect(readAddress(writeAddress({ filter, view: "changes", isRecording: false }))).toEqual({ filter, view: "changes", isRecording: false })
  expect(readAddress(writeAddress({ test: lever, view: "changes", isRecording: false }))).toEqual({ test: lever, view: "changes", isRecording: false, filter: NO_FILTER })
  expect(readAddress("?tick=x&view=y&block=1&show=all")).toEqual({ view: "changes", isRecording: false, filter: NO_FILTER })
})

test("a link that names only a test keeps its tick for every run of it", () => {
  const other = { file: lever.file, name: "another" }
  const link = readAddress(`?${new URLSearchParams({ file: lever.file, test: lever.name, tick: "12", player: "Sam" })}`)
  expect(placeFor(link, "papercut/1.json", lever)).toEqual({ tick: 12, player: "Sam" })
  expect(placeFor(link, "papercut/2.json", other)).toEqual({})
  expect(placeFor(readAddress("?run=1.json&tick=3"), "1.json", lever)).toEqual({ tick: 3 })
  expect(placeFor(readAddress("?run=1.json&tick=3"), "2.json", lever)).toEqual({})
})

describe("the first difference", () => {
  const failed = fixtureRuns.find((run) => run.outcome === "fail")!
  const at = (where: string): RunFile => ({ ...failed, observed: { ...failed.observed, Sam: [] }, comparison: { ...failed.comparison!, first: { ...failed.comparison!.first!, where } } })

  test("has a position when it is about a block", () => {
    expect(openRun("x", at("1 0 0")).difference?.key).toBe("1 0 0")
    expect(openRun("x", at('check "a"')).difference?.key).toBeUndefined()
  })
  test("opens the player who saw it", () => {
    expect(openRun("x", at("1 0 0 seen by Sam"))).toMatchObject({ player: "Sam", difference: { key: "1 0 0" } })
    expect(openRun("x", at("Sam")).player).toBe("Sam")
    expect(openRun("x", at("1 0 0")).player).toBe("Tester")
    expect(openRun("x", at("1 0 0"), "Sam").player).toBe("Sam")
  })
  test("is told without the properties both sides share", () => {
    expect(contrast("lever[face=floor,powered=true]", "lever[face=floor,powered=false]")).toEqual({ expected: "lever powered=true", actual: "powered=false" })
    expect(contrast("lever[face=floor,powered=true]", "no change, still lever[face=floor,powered=false] (lever[face=floor,powered=true] at tick 3)"))
      .toEqual({ expected: "lever powered=true", actual: "no change, still powered=false (powered=true at tick 3)" })
    expect(contrast("no change, still redstone_lamp[lit=true] (redstone_lamp[lit=false] at tick 9)", "redstone_lamp[lit=false]"))
      .toEqual({ expected: "no change, still redstone_lamp lit=true (lit=false at tick 9)", actual: "lit=false" })
    expect(contrast("stone", "air")).toEqual({ expected: "stone", actual: "air" })
  })
})

test("a test that only compares its checks says nothing about blocks", () => {
  const run = fixtureRuns.find((other) => other.outcome === "fail")!
  const comparison = { equal: false, expected: {}, expectedChecks: [{ name: "ticks", value: 3 }] }
  expect(openRun("x", { ...run, comparison }).expected).toBeUndefined()
  expect(openRun("x", { ...run, comparison: { equal: false, expected: {} } }).expected).toBeDefined()
})

test("every fixture is a valid run file", () => {
  for (const run of fixtureRuns) expect(parseRunFile(JSON.stringify(run))).toEqual(JSON.parse(JSON.stringify(run)))
})
