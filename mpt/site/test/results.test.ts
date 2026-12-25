import { describe, expect, test } from "vitest"
import { type Sample, sampleRun } from "../fixtures/sample.ts"
import type { Action, Outcome } from "../../src/protocol.ts"
import { addBefore, arrange, type Run } from "../shared/collect.ts"
import { changeOf, countResults, matcher, resultsOf, type Show } from "../shared/results.ts"
import { readAddress, writeAddress } from "../src/address.ts"

const FILE = "mpt/tests/redstone.test.ts"
const entry = (name: string, server: string, outcome: Outcome, sample: Sample = {}): Run => {
  const run = sampleRun(FILE, name, server, outcome, sample)
  return { server, date: run.date!, run }
}
const only = (runs: Run[]) => arrange(runs, { Redstone: ["redstone"] }).results.files[0]!.tests[0]!
const noDriver = { driver: false }

describe("the results", () => {
  test("follow the suite: a test without a run is not run, and a run without a test is left out", () => {
    const { results, outdated } = arrange([entry("a lever", "vanilla", "pass"), entry("gone", "vanilla", "pass")], {}, [{ file: FILE, name: "a lever" }, { file: FILE, name: "new" }])
    expect(results.files[0]!.tests.map((each) => [each.name, resultsOf(each)])).toEqual([["a lever", ["pass"]], ["new", ["not-run"]]])
    expect(outdated).toBe(1)
  })

  test("count every outcome for itself", () => {
    const { results } = arrange([entry("a", "x", "pass"), entry("b", "x", "fail"), entry("c", "x", "unsupported"), entry("d", "x", "recorded")], {})
    expect(Object.fromEntries(countResults(results.files[0]!.tests, 0))).toEqual({ pass: 1, fail: 1, unsupported: 1, recorded: 1 })
  })

  test("put the reference first, then servers with a driver", () => {
    const runs = [entry("a", "paper", "pass", noDriver), entry("a", "papercut", "pass"), entry("a", "vanilla-commands", "pass", noDriver), entry("a", "vanilla", "pass")]
    expect(arrange(runs, {}).results.servers.map(({ name }) => name)).toEqual(["vanilla", "papercut", "vanilla-commands", "paper"])
  })

  test("keep two tests apart whose names make the same id", () => {
    const { details } = arrange([entry("a lever!", "x", "pass"), entry("a lever?", "x", "pass")], {})
    expect([...details.keys()]).toEqual(["redstone/a-lever", "redstone/a-lever-2"])
  })
})

describe("a server without a driver", () => {
  test("counts where vanilla passes in the same way", () => {
    const { results } = only([entry("a", "paper", "fail", noDriver), entry("a", "vanilla-commands", "pass", noDriver)])
    expect(resultsOf({ results })).toEqual(["pass", "fail"])
  })

  test.each<Outcome>(["pass", "fail"])("is unsupported after a %s when vanilla fails too, and vanilla is not blamed either", (outcome) => {
    const { results } = only([entry("a", "paper", outcome, noDriver), entry("a", "vanilla-commands", "fail", noDriver)])
    expect(resultsOf({ results })).toEqual(["unsupported", "unsupported"])
  })

  test("is unsupported when nobody asked vanilla", () => {
    expect(resultsOf(only([entry("a", "paper", "fail", noDriver)]))).toEqual(["unsupported"])
  })

  test("is not blamed when a player turns and clicks in one tick", () => {
    const click: Action = { kind: "use", pos: [0, 0, 0], face: "up" }
    const turning = (tick: number): Sample => ({
      operations: [{ tick: 1, kind: "act", player: "Tester", action: { kind: "move", to: [1, 0, 1], yaw: 90 } }, { tick, kind: "act", player: "Tester", action: click }],
    })
    const control = entry("a", "vanilla-commands", "pass", noDriver)
    const second = (runs: Run[]) => resultsOf(only(runs))[1]
    expect(second([control, entry("a", "paper", "fail", { ...noDriver, ...turning(1) })])).toBe("unsupported")
    expect(second([control, entry("a", "paper", "fail", { ...noDriver, ...turning(2) })])).toBe("fail")
    expect(resultsOf(only([entry("a", "papercut", "fail", turning(1))]))).toEqual(["fail"])
  })
})

describe("an earlier set of runs", () => {
  const { results } = arrange([entry("a", "x", "pass"), entry("b", "x", "fail"), entry("c", "x", "pass"), entry("d", "x", "pass")], {})
  addBefore(results, [entry("a", "x", "unsupported"), entry("b", "x", "pass"), entry("c", "x", "pass")])

  test("shows what broke and what got fixed, and nothing about new tests", () => {
    expect(results.files[0]!.tests.map((each) => changeOf(each, 0))).toEqual(["fixed", "broke", undefined, undefined])
  })
})

describe("the filters", () => {
  const { results } = arrange([
    entry("both pass", "vanilla", "pass"), entry("both pass", "x", "pass"),
    entry("x fails", "vanilla", "pass"), entry("x fails", "x", "fail"),
    entry("x cannot", "vanilla", "pass"), entry("x cannot", "x", "unsupported"),
    entry("only vanilla", "vanilla", "pass"),
  ], { Redstone: ["redstone"] })
  const found = (show: Show, server?: string, text = "") => {
    const matches = matcher({ show, server, text }, results)
    return results.files.flatMap((file) => file.tests.filter((each) => matches(each, file)).map(({ name }) => name))
  }

  test.each<[Show, string | undefined, string[]]>([
    ["broken-here", "x", ["x fails"]],
    ["broken-here", "vanilla", []],
    ["disagree", undefined, ["x fails"]],
    ["unsupported", "x", ["x cannot"]],
    ["not-run", "x", ["only vanilla"]],
  ])("%s on %s", (show, server, names) => {
    expect(found(show, server)).toEqual(names)
  })

  test("search in the name, the file and the category", () => {
    expect(found("all", undefined, "REDSTONE cannot")).toEqual(["x cannot"])
    expect(found("all", undefined, "piston")).toEqual([])
  })
})

test("a link holds everything that the page shows", () => {
  const address = { text: "a lever", show: "disagree", server: "x", test: "redstone/a", left: "x", right: "vanilla", tick: 3 } as const
  expect(readAddress(writeAddress(address).replace(/^[^?]*/, ""))).toEqual(address)
  expect(readAddress("?show=nonsense&tick=x")).toMatchObject({ show: "all", tick: undefined })
})
