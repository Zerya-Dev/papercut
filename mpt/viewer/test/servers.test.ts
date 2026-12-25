import { describe, expect, test } from "vitest"
import type { Outcome } from "../../src/protocol.ts"
import type { RunEntry } from "../shared/api.ts"
import { catalog } from "../src/model/catalog.ts"
import { RECORDING, rightOf, serversOf, serversOn, serversToMeasure } from "../src/model/servers.ts"

const ENGINES = ["paper", "papercut", "pumpkin", "vanilla"]
const one = { file: "a.test.ts", name: "one" }
const run = (engine: string, outcome: Outcome = "pass"): RunEntry =>
  ({ id: engine, modified: 1, ...one, engine, engineVersion: "1", minecraft: "1", outcome, lastTick: 1, changes: 1, blocks: [] })
const testWith = (...runs: RunEntry[]) => catalog({ runner: true, engines: ENGINES, tests: [one] }, runs).find(one)!

test("the page is about papercut alone until a person compares", () => {
  expect(serversOn(ENGINES, undefined, [])).toEqual(["papercut"])
  expect(serversOn(ENGINES, "paper", ["vanilla", "gone", "paper", "papercut"])).toEqual(["paper", "vanilla", "papercut"])
  expect(serversOn(ENGINES, "gone", [])).toEqual(["papercut"])
  expect(serversOn(["a", "b"], undefined, [])).toEqual(["a"])
  expect(serversOn([], undefined, ["vanilla"])).toEqual([])
})

test("a benchmark compares papercut with vanilla until a person chooses", () => {
  expect(serversToMeasure(ENGINES, undefined)).toEqual(["vanilla", "papercut"])
  expect(serversToMeasure(ENGINES, ["pumpkin", "papercut"])).toEqual(["papercut", "pumpkin"])
})

test("a server that is off can be chosen where it has a run", () => {
  expect(serversOf(testWith(run("pumpkin")), ENGINES, ["papercut", "vanilla"])).toEqual(["papercut", "vanilla", "pumpkin"])
})

describe("the second scene", () => {
  const right = (runs: RunEntry[], left: string, wanted?: string, hasRecording = true) =>
    rightOf(testWith(...runs), ["papercut", "vanilla", "paper"], left, wanted, hasRecording)
  const all = [run("papercut"), run("vanilla"), run("paper")]

  test("shows the first other server of the page that could run the test, or else the recording", () => {
    expect(right(all, "papercut")).toBe("vanilla")
    expect(right(all, "vanilla")).toBe("papercut")
    expect(right([run("papercut"), run("vanilla", "unsupported"), run("paper")], "papercut")).toBe("paper")
    expect(right([run("papercut")], "papercut")).toBe(RECORDING)
    expect(right([run("papercut")], "papercut", undefined, false)).toBeUndefined()
  })

  test("shows what a person chose, if there is something to show and it is not on the left already", () => {
    expect(right(all, "papercut", "paper")).toBe("paper")
    expect(right(all, "papercut", RECORDING)).toBe(RECORDING)
    expect(right(all, "paper", "paper")).toBe("papercut")
    expect(right([run("papercut"), run("vanilla")], "papercut", "paper")).toBe("vanilla")
  })
})
