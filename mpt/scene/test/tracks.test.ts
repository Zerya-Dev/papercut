import { expect, test } from "vitest"
import type { Event, Place, Probe } from "../../src/protocol.ts"
import { type Entity, timeline, tracksOf } from "../src/time/index.ts"

type Change = Probe extends infer P ? (P extends { kind: "entity" } ? Omit<P, "kind" | "entity"> : never) : never

const SAND = { change: "appear", type: "falling_block", yaw: 0, pitch: 0 } as const
const COW = { change: "appear", type: "cow", yaw: 0, pitch: 0 } as const
const FLOOR = [-1, 0, 1, 2, 3].map((x) => ({ pos: [x, 0, 0] as Place, state: "stone" }))

function seen(name: string, changes: Change[], events: Event[] = [], scene = FLOOR, lastTick = 60) {
  const probes = changes.map((change) => ({ kind: "entity", entity: name, ...change }) as Probe)
  const tracks = tracksOf(probes, timeline(scene, events), lastTick)
  return (tick: number): Entity | undefined => tracks.at(tick)[0]
}

const heights = (at: (tick: number) => Entity | undefined, ticks: number[]) => ticks.map((tick) => Number(at(tick)?.pos[1].toFixed(4)))

// The places are those that the server had inside, while it told only the two at tick 2 and 22.
const LONG_FALL: Change[] = [
  { tick: 2, ...SAND, pos: [2.5, 40, 0.5] },
  { tick: 2, change: "velocity", velocity: [0, -0.0392, 0] },
  { tick: 2, change: "move", pos: [2.5, 39.96, 0.5], ground: false },
  { tick: 22, change: "velocity", velocity: [0, -0.6777, 0] },
  { tick: 22, change: "move", pos: [2.5, 31.8829, 0.5] },
]

test("a block falls between two places that were told", () => {
  const at = seen("falling_block", LONG_FALL)
  expect(heights(at, [2, 3, 4, 5, 10, 22])).toEqual([39.96, 39.8808, 39.7632, 39.6079, 38.2927, 31.8829])
  expect([2, 3, 21, 22].map((tick) => at(tick)!.isRecorded)).toEqual([true, false, false, true])
})

// The way that vanilla's server had inside, while it told only these.
test("an item without gravity hangs in the air, or flies on without falling", () => {
  const ITEM = { change: "appear", type: "item", yaw: 0, pitch: 0 } as const
  const hanging = seen("item", [{ tick: 2, ...ITEM, pos: [2.5, 2.5, 0.5] }, { tick: 2, change: "move", ground: false }])
  expect(heights(hanging, [2, 10, 60])).toEqual([2.5, 2.5, 2.5])
  const thrown = seen("item", [
    { tick: 2, ...ITEM, pos: [0.5, 2.5, 0.5], velocity: [0.3, 0.2, 0.1] },
    { tick: 2, change: "velocity", velocity: [0.294, 0.196, 0.098] },
    { tick: 2, change: "move", pos: [0.8, 2.7, 0.6001], ground: false },
    { tick: 22, change: "velocity", velocity: [0.1963, 0.1309, 0.0654] },
    { tick: 22, change: "move", pos: [5.6863, 5.9575, 2.2288] },
  ])
  for (const [tick, height] of [[3, 2.896], [7, 3.6416], [12, 4.4927], [42, 8.1321]] as const) expect(thrown(tick)!.pos[1]).toBeCloseTo(height, 2)
})

test("a moment between two ticks lies between their places, in any order of asking", () => {
  const at = seen("falling_block", LONG_FALL)
  const late = at(41.35)!.pos
  const [before, after] = [at(4)!.pos[1], at(5)!.pos[1]]
  expect(at(4.25)!.pos[1]).toBeCloseTo(before + (after - before) / 4, 9)
  expect(at(4.25)!.isRecorded).toBe(false)
  expect(at(41.35)!.pos).toEqual(late)
})

test("a falling block is there until it is a block again, and never below it", () => {
  const events: Event[] = [{ tick: 3, kind: "block", pos: [0, 4, 0], state: "air" }, { tick: 15, kind: "block", pos: [0, 1, 0], state: "sand" }]
  const at = seen("falling_block", [
    { tick: 3, ...SAND, pos: [0.5, 4, 0.5] },
    { tick: 3, change: "velocity", velocity: [0, -0.0392, 0] },
    { tick: 3, change: "move", pos: [0.5, 3.96, 0.5], ground: false },
    { tick: 15, change: "disappear" },
  ], events, [...FLOOR, { pos: [0, 4, 0], state: "sand" }])
  expect([at(2.9), at(15)]).toEqual([undefined, undefined])
  expect(at(3)!.block).toBe("sand")
  const way = Array.from({ length: 48 }, (_, index) => at(3 + index / 4)!.pos[1])
  expect(way).toEqual(way.toSorted((a, b) => b - a))
  expect(way.at(-1)).toBeGreaterThanOrEqual(1)
})

test("the recording's word about a falling block counts more than what goes away beside it", () => {
  const at = seen("falling_block", [{ tick: 3, ...SAND, pos: [0.5, 4, 0.5], block: "gravel" }], [], [...FLOOR, { pos: [0, 4, 0], state: "sand" }])
  expect(at(3)!.block).toBe("gravel")
  expect(seen("falling_block", [{ tick: 3, ...SAND, pos: [0.5, 4, 0.5] }])(3)!.block).toBeUndefined()
})

test("an entity keeps what was told about it until something else is told", () => {
  const at = seen("sheep", [
    { tick: 2, ...COW, type: "sheep", pos: [0.5, 1, 0.5] },
    { tick: 2, change: "state", health: 8, variant: "red", sheared: true },
    { tick: 9, change: "state", sheared: false },
  ])
  expect([8, 9].map((tick) => at(tick)!).map(({ health, variant, sheared, baby }) => [health, variant, sheared, baby])).toEqual([[8, "red", true, false], [8, "red", false, false]])
  expect(at(9)).toMatchObject({ name: "sheep", type: "sheep" })
})

test("what stands does not sink before it is hit, although nobody said that it stands", () => {
  const at = seen("cow", [
    { tick: 2, ...COW, pos: [0.5, 1, 0.5] },
    { tick: 2, change: "velocity", velocity: [0, -0.0784, 0] },
    { tick: 14, change: "velocity", velocity: [0.2, 0.2, 0] },
    { tick: 14, change: "move", pos: [0.9, 1.36, 0.5], ground: false },
  ])
  expect(heights(at, [3, 8, 12])).toEqual([1, 1, 1])
  expect(at(8)!.pos[0]).toBe(0.5)
})

test("something walks only in the ticks before its new place was told, and its legs with it", () => {
  const at = seen("cow", [
    { tick: 2, ...COW, pos: [0.5, 1, 0.5] },
    { tick: 2, change: "move", ground: true },
    { tick: 40, change: "move", pos: [1.1, 1, 0.5], yaw: -90 },
  ])
  expect([37, 38, 39, 40].map((tick) => Number(at(tick)!.pos[0].toFixed(3)))).toEqual([0.5, 0.7, 0.9, 1.1])
  expect(at(30)!.walk).toEqual({ position: 0, speed: 0 })
  expect(at(40)!.walk.speed).toBeGreaterThan(0.5)
  expect([at(30)!.yaw, at(40)!.yaw, at(40)!.body]).toEqual([0, -90, -90])
})

test("an entity has what was told until then", () => {
  const at = seen("cow", [
    { tick: 2, ...COW, pos: [0.5, 1, 0.5] },
    { tick: 2, change: "state", health: 10, baby: true },
    { tick: 9, change: "hurt", damage: "fall" },
    { tick: 9, change: "state", health: 3 },
    { tick: 12, change: "equip", slot: "head", item: "stone", count: 1 },
    { tick: 15, change: "equip", slot: "head" },
    { tick: 20, change: "event", event: "death" },
  ])
  expect(at(5)).toMatchObject({ health: 10, baby: true, sinceHurt: undefined, items: {} })
  expect(at(12.5)).toMatchObject({ health: 3, baby: true, sinceHurt: 3.5, age: 10.5, items: { head: { item: "stone", count: 1 } } })
  expect(at(21)).toMatchObject({ items: {}, sinceDeath: 1 })
})

test("a second entity with the same name is another one", () => {
  const at = seen("cow", [
    { tick: 2, ...COW, pos: [0.5, 1, 0.5] },
    { tick: 5, change: "disappear" },
    { tick: 8, ...COW, pos: [2.5, 1, 0.5] },
  ])
  expect([4, 5, 7, 8].map((tick) => at(tick)?.pos[0])).toEqual([0.5, undefined, undefined, 2.5])
})
