import { describe, expect, test } from "vitest"
import type { Event, RunFile } from "../../src/protocol.ts"
import { fixtureRuns } from "../fixtures/runs.ts"
import { describeChange, parseBlock } from "../src/model/block.ts"
import { mismatches, signals } from "../src/model/signal.ts"
import { changesAt, compareEvents, differences, effectTick, jump, lastTickOf, stateAt, timeline, windowFrom, worldAt } from "../src/model/world.ts"

const block = (tick: number, pos: [number, number, number], state: string): Event => ({ tick, kind: "block", pos, state })
const fixture = (engine: string, name: string): RunFile => fixtureRuns.find((run) => run.engine.engine === engine && run.test.name.includes(name))!

const scene = [
  { pos: [0, 0, 0] as [number, number, number], state: "stone" },
  { pos: [1, 0, 0] as [number, number, number], state: "redstone_lamp[lit=false]" },
]

describe("the world at a tick", () => {
  const seen = timeline(scene, [
    block(5, [1, 0, 0], "redstone_lamp[lit=false]"),
    block(2, [1, 0, 0], "redstone_lamp[lit=true]"),
    block(3, [0, 0, 0], "air"),
    block(4, [-1, 2, 0], "torch"),
  ])

  test("starts with the scene", () => {
    expect([...worldAt(seen, 0)]).toEqual([["0 0 0", "stone"], ["1 0 0", "redstone_lamp[lit=false]"]])
  })

  test("holds every change up to and including that tick", () => {
    expect(worldAt(seen, 1).get("1 0 0")).toBe("redstone_lamp[lit=false]")
    expect(worldAt(seen, 2).get("1 0 0")).toBe("redstone_lamp[lit=true]")
    expect(worldAt(seen, 4).get("1 0 0")).toBe("redstone_lamp[lit=true]")
    expect(worldAt(seen, 99).get("1 0 0")).toBe("redstone_lamp[lit=false]")
  })

  test("has no entry where a block was removed, and one where it was added", () => {
    expect(worldAt(seen, 3).has("0 0 0")).toBe(false)
    expect(stateAt(seen, "0 0 0", 3)).toBe("air")
    expect(worldAt(seen, 4).get("-1 2 0")).toBe("torch")
  })

  test("lists the ticks with changes in order", () => {
    expect(seen.changeTicks).toEqual([2, 3, 4, 5])
    expect(jump(seen.changeTicks, 3, 1)).toBe(4)
    expect(jump(seen.changeTicks, 3, -1)).toBe(2)
    expect(jump(seen.changeTicks, 5, 1)).toBeUndefined()
  })

  test("tells what changed", () => {
    expect(changesAt(seen, 2)).toEqual([{ key: "1 0 0", before: "redstone_lamp[lit=false]", after: "redstone_lamp[lit=true]" }])
    expect(changesAt(seen, 1)).toEqual([])
  })
})

describe("events that are not changes", () => {
  test("blocks of the previous test, cleared in tick 0, do not touch the scene", () => {
    const seen = timeline(scene, [block(0, [0, 0, 0], "air"), block(0, [7, 0, 0], "air"), block(1, [0, 0, 0], "stone")])
    expect(worldAt(seen, 0).get("0 0 0")).toBe("stone")
    expect(seen.changeTicks).toEqual([])
  })

  test("the scene arriving in tick 1 is not a change", () => {
    const seen = timeline(scene, scene.map(({ pos, state }) => block(1, pos, state)))
    expect(seen.changeTicks).toEqual([])
    expect(seen.events.get(1)).toHaveLength(2)
  })
})

describe("expected and actual", () => {
  const run = fixture("papercut", "lever")
  const actual = timeline(run.scene, run.observed.Tester!)
  const expected = timeline(run.scene, run.comparison!.expected.Tester!)

  test("differ in the lamp from tick 6 to 9", () => {
    const wrong = Array.from({ length: 16 }, (_, tick) => tick).filter((tick) => differences(worldAt(actual, tick), worldAt(expected, tick)).length > 0)
    expect(wrong).toEqual([6, 7, 8, 9])
    expect(differences(worldAt(actual, 6), worldAt(expected, 6))).toEqual(["1 0 0"])
  })

  test("events of a tick are paired without looking at their order", () => {
    const [a, b, c] = [block(3, [0, 0, 0], "stone"), block(3, [1, 0, 0], "dirt"), block(3, [2, 0, 0], "sand")]
    expect(compareEvents([a, b], [b, a])).toEqual([{ event: b, verdict: "same" }, { event: a, verdict: "same" }])
    expect(compareEvents([a, b], [b, c])).toEqual([
      { event: b, verdict: "same" },
      { event: c, verdict: "extra" },
      { event: a, verdict: "missing" },
    ])
    expect(compareEvents([a], [a, a]).map(({ verdict }) => verdict)).toEqual(["same", "extra"])
  })

  test("signals show where the lines part", () => {
    const [lamp, lever] = signals([actual, expected])
    expect(lever).toMatchObject({ key: "0 1 0", name: "lever", property: "powered" })
    expect(lamp).toMatchObject({ key: "1 0 0", name: "redstone_lamp", property: "lit" })
    expect(lamp!.lines[0]!.map(({ tick, level }) => [tick, level])).toEqual([[0, 0], [1, 1], [6, 0]])
    expect(mismatches(lamp!.lines[0]!, lamp!.lines[1]!, 15)).toEqual([[6, 10]])
    expect(mismatches(lever!.lines[0]!, lever!.lines[1]!, 15)).toEqual([])
  })
})

describe("signals", () => {
  const levels = (states: string[]) => {
    const seen = timeline([{ pos: [0, 0, 0], state: states[0]! }], states.slice(1).map((state, index) => block(index + 1, [0, 0, 0], state)))
    return signals([seen])[0]!.lines[0]!.map(({ level }) => level)
  }

  test("power is drawn out of 15", () => expect(levels(["redstone_wire[power=0]", "redstone_wire[power=15]", "redstone_wire[power=3]"])).toEqual([0, 1, 0.2]))
  test("a block that appears goes up", () => expect(levels(["air", "stone", "air"])).toEqual([0, 1, 0]))
  test("words get steps", () => expect(levels(["rail[shape=a]", "rail[shape=b]", "rail[shape=c]"])).toEqual([0, 0.5, 1]))
  test("blocks that never change have no signal", () => expect(signals([timeline(scene, [])])).toEqual([]))
})

test("an operation belongs to the tick in which it takes effect", () => {
  const run = fixture("papercut", "lever")
  const uses = run.operations.filter((operation) => operation.kind === "act")
  expect(uses.map((operation) => effectTick(operation, run))).toEqual([1, 6])
  expect(effectTick({ tick: 15, kind: "leave", player: "Tester" }, run)).toBe(15)
})

test("the last tick covers everything that was seen or expected", () => {
  const run = fixture("papercut", "lever")
  expect(lastTickOf(run)).toBe(15)
  expect(lastTickOf({ ...run, lastTick: 8 })).toBe(10)
})

test("block states are read and changes described", () => {
  expect(parseBlock("minecraft:lever[face=floor,powered=true]")).toEqual({ name: "lever", props: { face: "floor", powered: "true" } })
  expect(parseBlock("stone")).toEqual({ name: "stone", props: {} })
  expect(describeChange("lever[face=floor,powered=true]", "lever[face=floor,powered=false]")).toBe("powered true → false")
  expect(describeChange("air", "stone")).toBe("air → stone")
})

test("a long run is shown through a window that rests until the tick leaves it", () => {
  expect(windowFrom(0, 50, 100)).toBe(0)
  expect(windowFrom(0, 1000, 1000)).toBe(761)
  expect(windowFrom(761, 1003, 1003)).toBe(764)
  expect(windowFrom(764, 900, 1003)).toBe(764)
  expect(windowFrom(764, 763, 1003)).toBe(583)
  expect(windowFrom(0, 240, 1003)).toBe(180)
  expect(windowFrom(764, 0, 1003)).toBe(0)
})
