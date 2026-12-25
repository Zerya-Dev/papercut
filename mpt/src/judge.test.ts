import { expect, test } from "vitest"
import type { Event, RunFile } from "./protocol.ts"
import { toExpected } from "./expected.ts"
import { Failure, OutOfSight, Stopped } from "./failure.ts"
import { firstDifference, judge, showsNothing } from "./judge.ts"
import { changesIn, Digest, firstMessageDifference, resultOf } from "./result.ts"
import { emptyRunFile } from "./run.ts"

const OFF = "redstone_lamp[lit=false]"
const ON = "redstone_lamp[lit=true]"
const lamp = (tick: number, state: string, x = 0): Event => ({ tick, kind: "block", pos: [x, 0, 0], state })

function runOf(events: Event[] | Record<string, Event[]>, checks: RunFile["checks"] = [], minecraft = "26.4.1"): RunFile {
  const hello = { protocol: 1, engine: "x", engineVersion: "1", minecraft, capabilities: ["exact-step"], extensions: [] }
  return {
    ...emptyRunFile({ file: "a.test.ts", name: "a" }, hello),
    scene: [{ pos: [0, 0, 0], state: OFF }],
    observed: Array.isArray(events) ? { Tester: events } : events,
    checks,
    lastTick: 10,
  }
}

const expectedFrom = (file: RunFile) => toExpected(file.engine, resultOf(file))
const judged = (expected: RunFile, actual: RunFile, stopped?: Error) =>
  judge({ file: actual, ...(stopped && { stopped }) }, expectedFrom(expected), "record it")

test("sending the same state again is not a change", () => {
  const events = [lamp(2, OFF), lamp(3, ON), lamp(3, ON), lamp(4, ON), lamp(4, "air", 5)]
  expect(changesIn([{ pos: [0, 0, 0], state: OFF }], events)).toEqual([lamp(3, ON)])
})

test("the order inside a tick does not matter, the order of ticks does", () => {
  expect(judged(runOf([lamp(2, ON, 1), lamp(2, ON)]), runOf([lamp(2, ON), lamp(2, ON, 1)])).outcome).toBe("pass")
  expect(judged(runOf([lamp(2, ON, 1), lamp(3, ON)]), runOf([lamp(2, ON), lamp(3, ON, 1)])).outcome).toBe("fail")
})

test("shows the first difference with what the other side had", () => {
  const { outcome, comparison } = judged(runOf([lamp(3, ON), lamp(9, OFF)]), runOf([lamp(5, ON), lamp(9, OFF)]))
  expect(outcome).toBe("fail")
  expect(comparison?.first).toEqual({ tick: 3, where: "0 0 0", expected: ON, actual: `no change, still ${OFF} (${ON} at tick 5)` })
})

test("an extra change is a difference too", () => {
  expect(judged(runOf([lamp(3, ON)]), runOf([lamp(3, ON), lamp(3, ON, 1)])).comparison?.first).toEqual({
    tick: 3,
    where: "1 0 0",
    expected: "no change, still air",
    actual: ON,
  })
})

test("every player is compared", () => {
  const file = judged(runOf({ Alex: [lamp(3, ON)], Sam: [lamp(3, ON)] }), runOf({ Alex: [lamp(3, ON)], Sam: [] }))
  expect(file.comparison?.first?.where).toBe("0 0 0 seen by Sam")
})

test("checks replace the comparison of block changes", () => {
  const expected = runOf([lamp(3, ON)], [{ tick: 3, name: "ticks", value: { a: 1, b: 2 } }])
  expect(judged(expected, runOf([lamp(4, ON)], [{ tick: 4, name: "ticks", value: { b: 2, a: 1 } }])).outcome).toBe("pass")
  expect(judged(expected, runOf([lamp(3, ON)], [{ tick: 3, name: "ticks", value: 5 }])).comparison?.first).toMatchObject({ tick: 3, actual: 5 })
  expect(judged(expected, runOf([lamp(3, ON)])).comparison?.first?.actual).toBe("no such check")
})

test("a check with a table shows the row that differs", () => {
  const table = Object.fromEntries(Array.from("abcdefgh", (name) => [name, "stays"]))
  const checked = (value: unknown) => runOf([], [{ tick: 3, name: "becomes", value }])
  expect(judged(checked(table), checked({ ...table, c: "air" })).comparison?.first).toEqual({
    tick: 3,
    where: 'check "becomes", c',
    expected: "stays",
    actual: "air",
  })
  expect(judged(checked(table), checked({ ...table, x: "air" })).comparison?.first).toMatchObject({ where: 'check "becomes", x', expected: "nothing" })
})

test("a check that was never recorded is a difference", () => {
  const checked = runOf([lamp(3, ON)], [{ tick: 3, name: "ticks", value: 5 }])
  expect(judged(runOf([lamp(3, ON)]), checked)).toMatchObject({ outcome: "fail", comparison: { first: { tick: 3 } } })
})

test("no expected result is never a pass", () => {
  const file = judge({ file: runOf([lamp(3, ON)]) }, undefined, "record it with: x")
  expect(file).toMatchObject({ outcome: "error", reason: "no expected result, record it with: x" })
})

test("other reasons than a comparison keep their outcome", () => {
  const good = runOf([lamp(3, ON)])
  expect(judged(good, good, new Failure("setup-failed", "x")).outcome).toBe("setup-failed")
  expect(judged(good, good, new Failure("unsupported", "x")).outcome).toBe("unsupported")
  expect(judged(good, good, new Error("x")).outcome).toBe("error")
  expect(judged(good, runOf([lamp(3, ON)], [], "26.3")).outcome).toBe("unsupported")
})

test("a scene that vanilla shows differently is a failed setup", () => {
  const other = { ...runOf([]), scene: [{ pos: [0, 0, 0] as [number, number, number], state: ON }] }
  expect(judged(runOf([lamp(3, ON)]), other).outcome).toBe("setup-failed")
})

test("a stopped run fails even if everything before was equal", () => {
  const stop = new Stopped({ tick: 5, where: "Tester", expected: "connected", actual: "disconnected: bye" })
  expect(judged(runOf([lamp(3, ON)]), runOf([lamp(3, ON)]), stop)).toMatchObject({ outcome: "fail", comparison: { first: { tick: 5 } } })
  expect(judged(runOf([lamp(3, ON)]), runOf([]), stop).comparison?.first?.tick).toBe(3)
})

test("what happens out of sight is an error, unless something was wrong before", () => {
  const lost = new OutOfSight(4, "tick 4: out of sight")
  const expected = runOf([lamp(3, ON), lamp(9, OFF)])
  expect(judged(expected, runOf([lamp(3, ON)]), lost)).toMatchObject({ outcome: "error", reason: "tick 4: out of sight" })
  expect(judged(expected, runOf([lamp(4, ON)]), lost)).toMatchObject({ outcome: "fail", comparison: { first: { tick: 3 } } })
  const checked = (...values: number[]) => ({ ...runOf([]), checks: values.map((value) => ({ tick: value, name: "ticks", value })), lastTick: 4 })
  expect(judged(checked(2, 9), checked(2), lost).outcome).toBe("error")
  expect(judged(checked(2, 9), checked(3), lost).outcome).toBe("fail")
})

test("knows a result that a server doing nothing would also give", () => {
  expect(showsNothing(runOf([lamp(2, OFF)]))).toBe(true)
  expect(showsNothing(runOf([lamp(2, ON)]))).toBe(false)
  expect(showsNothing(runOf([], [{ tick: 1, name: "a", value: 1 }]))).toBe(false)
})

test("a last digest without any change shows nothing, an earlier one is fine", () => {
  const digests = (events: Event[], ...ticks: number[]) =>
    ticks.map((tick) => ({ tick, name: `after ${tick}`, value: new Digest(runOf([]).scene).of(events.filter((event) => event.tick <= tick)) }))
  const seen = [lamp(3, ON)]
  expect(showsNothing(runOf([], digests([], 2, 5)))).toBe(true)
  expect(showsNothing(runOf([lamp(2, OFF)], digests([], 2, 5)))).toBe(true)
  expect(showsNothing(runOf(seen, digests(seen, 2)))).toBe(true)
  expect(showsNothing(runOf(seen, digests(seen, 2, 5)))).toBe(false)

  const oneIsFarAway = { Alex: seen, Sam: [] }
  expect(showsNothing(runOf(oneIsFarAway, digests(seen, 2, 5)))).toBe(false)
  expect(showsNothing(runOf(oneIsFarAway, [...digests(seen, 2, 5), ...digests([], 5)]))).toBe(true)
})

test("a check with keys of messages also says what the player reads", () => {
  const says: Event = { tick: 3, kind: "message", text: "Too low", keys: "red argument.low(1)" }
  const checks = (value: string) => [{ tick: 3, name: "answer", value }]
  const run = judged(runOf([], checks("red argument.low(0)")), runOf([says], checks("red argument.low(1) | nothing")))
  expect(run.comparison?.first).toMatchObject({ actual: "red argument.low(1) | nothing", reads: "Too low | nothing" })
})

test("two runs are compared by blocks and by checks", () => {
  expect(firstDifference(runOf([lamp(3, ON)]), runOf([lamp(3, ON)]))).toBeUndefined()
  expect(firstDifference(runOf([]), runOf([], [{ tick: 2, name: "a", value: 1 }]))?.where).toBe('check "a"')
})

test("messages are compared apart from the blocks", () => {
  const says = (tick: number, text: string): Event => ({ tick, kind: "message", text })
  const [one, other] = [runOf([lamp(3, ON), says(4, "done")]), runOf([lamp(3, ON), says(6, "done")])]
  expect(firstDifference(one, other)).toBeUndefined()
  expect(firstMessageDifference(one, one)).toBeUndefined()
  expect(firstMessageDifference(one, other)).toEqual({
    tick: 4,
    where: "message to Tester",
    expected: "done",
    actual: 'no message ("done" at tick 6)',
  })
  const keyed = (keys: string) => runOf([{ ...says(4, "done"), keys } as Event])
  expect(firstMessageDifference(keyed("a.done"), one)).toBeUndefined()
  expect(firstMessageDifference(keyed("a.done"), keyed("red a.done"))).toMatchObject({ expected: "a.done", actual: "red a.done" })
  expect(firstMessageDifference(runOf({ Alex: [says(2, "hi")] }), runOf({ Alex: [] }))).toMatchObject({ tick: 2, actual: "no message" })
})
