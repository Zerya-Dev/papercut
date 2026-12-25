import { describe, expect, test } from "vitest"
import type { Event, RunFile } from "../../src/protocol.ts"
import { currentStep, openRun, troubleOf } from "../src/model/opened.ts"
import { partingTick, stepsOf, stepsOfBoth } from "../src/model/steps.ts"
import { timeline } from "../src/model/world.ts"

const LAMP: [number, number, number] = [1, 0, 0]
const lamp = (tick: number, lit: boolean): Event => ({ tick, kind: "block", pos: LAMP, state: `redstone_lamp[lit=${lit}]` })

function run(observed: Event[], expected: Event[] | undefined, more: Partial<RunFile> = {}): RunFile {
  return {
    format: 1,
    test: { file: "a.test.ts", name: "a" },
    engine: { protocol: 1, engine: "x", engineVersion: "1", minecraft: "26.4.1", capabilities: [], extensions: [] },
    outcome: "pass",
    origin: [0, 0, 0],
    scene: [{ pos: [0, 0, 0], state: "lever[powered=false]" }, { pos: LAMP, state: "redstone_lamp[lit=false]" }],
    operations: [
      { tick: 0, kind: "join", player: "Tester" },
      { tick: 1, kind: "act", player: "Tester", action: { kind: "use", pos: [0, 0, 0], face: "up" } },
      { tick: 1, kind: "step", ticks: 6 },
    ],
    observed: { Tester: observed },
    checks: [],
    lastTick: 7,
    ...(expected && { comparison: { equal: true, expected: { Tester: expected } } }),
    ...more,
  }
}
const short = (file: RunFile) => stepsOf(file, ["Tester"]).map(({ title, tick, state }) => `${tick} ${title}: ${state}`)

describe("the steps of a test", () => {
  test("are what it did, then what was checked while time passed", () => {
    expect(short(run([lamp(2, true), lamp(5, false)], [lamp(2, true), lamp(5, false)]))).toEqual([
      "1 Place the scene, 2 blocks: done",
      "2 Tester clicks lever at 0 0 0: done",
      "2 6 ticks pass: done",
      "2 redstone_lamp lights up: pass",
      "5 redstone_lamp goes out: pass",
    ])
  })

  test("fail where a change comes late, with both sides", () => {
    const steps = stepsOf(run([lamp(3, true)], [lamp(2, true)], { outcome: "fail" }), ["Tester"])
    expect(steps.slice(3)).toMatchObject([
      { tick: 2, state: "fail", title: "redstone_lamp lights up", key: "1 0 0", lines: [{ expected: "lit=true", actual: "no change" }] },
      { tick: 3, state: "fail", title: "redstone_lamp stays as it was", lines: [{ expected: "no change", actual: "lit=true" }] },
    ])
  })

  test("do not judge what the runner does not compare: messages and states that are only sent again", () => {
    const again = run([lamp(2, true), { tick: 2, kind: "message", text: "hi" }, lamp(4, true)], [lamp(2, true)])
    expect(short(again).slice(3)).toEqual(["2 redstone_lamp lights up: pass"])
  })

  test("are not reached after the run ended", () => {
    const file = run([], [lamp(6, true)], { lastTick: 3, outcome: "error", reason: "the server exited" })
    expect(short(file).slice(3)).toEqual(["3 redstone_lamp lights up: not-reached", "3 the server exited: fail"])
  })

  test("have no verdict without an expected result", () => {
    expect(short(run([lamp(2, true)], undefined, { outcome: "recorded" })).at(-1)).toBe("2 redstone_lamp lights up: done")
  })

  test("fold the test's own checks of one tick that passed", () => {
    const checks = [{ name: "a", value: 1 }, { name: "b", value: 2 }, { name: "c", value: 3 }]
    const file = run([lamp(2, true)], undefined, {
      checks: checks.map((check, index) => ({ ...check, tick: 7, value: index === 2 ? 4 : check.value })),
      comparison: { equal: false, expected: {}, expectedChecks: checks },
      outcome: "fail",
    })
    expect(short(file).slice(3)).toEqual(["2 redstone_lamp lights up: done", "7 2 checks: pass", "7 c: fail"])
  })
})

test("the first failed step is the one to show, until a person chooses another", () => {
  const opened = openRun("x", run([lamp(3, true)], [lamp(2, true)], { outcome: "fail" }))
  expect(currentStep(opened.steps, 2, undefined)).toMatchObject({ kind: "check", state: "fail" })
  expect(currentStep(opened.steps, 2, "scene")).toMatchObject({ kind: "scene" })
  expect(currentStep(opened.steps, 7, undefined)).toMatchObject({ tick: 3 })
})

test("two servers part at the first tick that differs", () => {
  const seen = (...events: Event[]) => timeline(run([], undefined).scene, events)
  expect(partingTick(seen(lamp(2, true), lamp(4, false)), seen(lamp(2, true), lamp(5, false)))).toBe(4)
  expect(partingTick(seen(lamp(2, true)), seen(lamp(2, true)))).toBeUndefined()
})

describe("two servers", () => {
  const steps = (file: RunFile) => openRun("x", file).steps
  const both = (left: RunFile, right: RunFile) => stepsOfBoth({ name: "papercut", steps: steps(left) }, { name: "pumpkin", steps: steps(right) })
    .filter(({ server }) => server !== undefined).map(({ tick, title, state, server }) => [server, tick, title, state])
  const good = run([lamp(2, true)], [lamp(2, true)])
  const wrong = run([], [lamp(2, true)], { outcome: "fail" })
  const broken = run([], undefined, { outcome: "error", reason: "invalid: the server closed the connection", lastTick: 5 })

  test("a step that failed on one of them says on which", () => {
    expect(both(good, wrong)).toEqual([["pumpkin", 2, "redstone_lamp lights up", "fail"]])
    expect(both(wrong, good)).toEqual([["papercut", 2, "redstone_lamp lights up", "fail"]])
    expect(both(good, broken)).toEqual([["pumpkin", 5, "the server closed the connection", "fail"]])
    expect(both(good, good)).toEqual([])
  })

  test("a step that failed on both belongs to none of them", () => {
    expect(both(wrong, wrong)).toEqual([])
  })

  test("the steps stay in order, each with a name of its own", () => {
    const all = stepsOfBoth({ name: "papercut", steps: steps(good) }, { name: "pumpkin", steps: steps(wrong) })
    expect(all.map(({ tick }) => tick)).toEqual(all.map(({ tick }) => tick).toSorted((a, b) => a - b))
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length)
  })

  test("a run that went wrong is worth looking at where it did", () => {
    expect(troubleOf(openRun("x", good))).toBeUndefined()
    expect(troubleOf(openRun("x", wrong))).toMatchObject({ tick: 2 })
    expect(troubleOf(openRun("x", broken))).toMatchObject({ tick: 5 })
  })
})
