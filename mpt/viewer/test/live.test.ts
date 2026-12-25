import { expect, test } from "vitest"
import type { Probe, RunFile, RunStep } from "../../src/protocol.ts"
import { stepsIn } from "../fixtures/fake-runner.ts"
import { fixtureRuns } from "../fixtures/runs.ts"
import { withStep, withSteps } from "../src/model/live.ts"
import { stepsOf } from "../src/model/steps.ts"

const REF = { file: "a.test.ts", name: "a" }
const follow = (steps: Iterable<RunStep>) => [...steps].reduce<RunFile | undefined>((run, step) => withStep(run, REF, "x", step), undefined)

test.each(fixtureRuns.map((run) => [`${run.test.name} on ${run.engine.engine}`, run] as const))("the steps of %s add up to its run file", (_, run) => {
  const { scene, operations, checks, lastTick, observed } = follow(stepsIn(run))!
  expect({ scene, operations, checks, lastTick, observed }).toEqual({
    scene: run.scene, operations: run.operations, checks: run.checks, lastTick: run.lastTick, observed: run.observed,
  })
})

const begin: RunStep = { kind: "begin", engine: fixtureRuns[0]!.engine, players: ["Tester"] }
const tick = (tick: number): RunStep => ({ kind: "tick", tick, observed: {} })

test("a running test shows its entities, also when many ticks come at once", () => {
  const appear = { kind: "entity", entity: "cow", change: "appear", type: "cow", pos: [1, 1, 1], yaw: 0, pitch: 0 } as const
  const noticed = (at: number, ...changes: object[]): RunStep => ({ kind: "tick", tick: at, observed: {}, probes: { Tester: changes.map((change) => ({ tick: at, ...change }) as Probe) } })
  const steps = [begin, noticed(1, appear), tick(2), noticed(3, { kind: "entity", entity: "cow", change: "disappear" })]
  expect(follow(steps)!.probes!.Tester).toHaveLength(2)
  expect(withSteps(undefined, REF, "x", steps)!.probes).toEqual(follow(steps)!.probes)
})

test("steps without a beginning are not shown", () => {
  expect(follow([tick(1), tick(2)])).toBeUndefined()
})

test("a test that starts again forgets the first time", () => {
  expect(follow([begin, tick(1), tick(2), begin, tick(1)])!.lastTick).toBe(1)
})

test("waiting for something counts the ticks that pass, until the next operation", () => {
  const until = { player: "Tester", blocks: [] }
  const run = follow([
    begin,
    tick(1),
    { kind: "operation", index: 1, operation: { tick: 1, kind: "step", ticks: 0, until } },
    tick(2),
    tick(3),
    { kind: "operation", index: 2, operation: { tick: 3, kind: "step", ticks: 2 } },
    tick(4),
  ])!
  expect(run.operations.slice(1).map((operation) => "ticks" in operation && operation.ticks)).toEqual([2, 2])
})

test("a step knows its line, and a change has the line that let the time pass", () => {
  const at = (line: number) => ({ source: { file: "a.test.ts", line, column: 3 } })
  const lamp = { pos: [1, 0, 0] as [number, number, number], state: "redstone_lamp[lit=false]" }
  const run = follow([
    { ...begin, expected: { Tester: [{ tick: 3, kind: "block", pos: [1, 0, 0], state: "redstone_lamp[lit=true]" }] } } as RunStep,
    { kind: "scene", scene: [lamp] },
    tick(1),
    { kind: "operation", index: 1, operation: { tick: 1, kind: "act", player: "Tester", action: { kind: "use", pos: [0, 0, 0], face: "up" }, ...at(4) } },
    { kind: "operation", index: 2, operation: { tick: 1, kind: "step", ticks: 3, ...at(5) } },
    { kind: "tick", tick: 2, observed: {} },
    { kind: "tick", tick: 3, observed: { Tester: [{ tick: 3, kind: "block", pos: [1, 0, 0], state: "redstone_lamp[lit=true]" }] } },
  ])!
  const lines = stepsOf(run, ["Tester"]).map(({ kind, source }) => [kind, source?.line])
  expect(lines).toContainEqual(["check", 5])
  expect(lines.map(([, line]) => line)).toContain(4)
})
