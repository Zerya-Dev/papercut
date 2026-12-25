import { expect, test } from "vitest"
import { isWhole, moved, type Range, rangeAfter, wholeOf, zoomed, zoomedAround } from "../src/model/range.ts"
import { type AppState, EMPTY } from "../src/state.ts"

const LAST = 701

const state = (tick: number, range: Range, { lastTick = LAST, name = "one", engine = "papercut" } = {}): AppState =>
  ({ ...EMPTY, tick, range, opened: { id: `${name} ${engine}`, lastTick, run: { test: { file: "a.test.ts", name } } } as AppState["opened"] })

test("a long run starts with a part that can be read, and a short one is whole", () => {
  const none = { ...EMPTY }
  expect(rangeAfter(state(0, none.range), none)).toEqual({ from: 0, ticks: 240 })
  expect(rangeAfter(state(3, none.range, { lastTick: 12 }), none)).toEqual({ from: 0, ticks: 13 })
  expect(rangeAfter(state(500, none.range), none)).toEqual({ from: 440, ticks: 240 })
})

test("the current tick stays in sight while it moves", () => {
  const before = state(239, { from: 0, ticks: 240 })
  const next = rangeAfter({ ...before, tick: 240 }, before)
  expect(next).toEqual({ from: 180, ticks: 240 })
  expect(rangeAfter({ ...before, tick: 100 }, before)).toBe(before.range)
  const back = state(180, next)
  expect(rangeAfter({ ...back, tick: 179 }, back)).toEqual({ from: 0, ticks: 240 })
  expect(rangeAfter({ ...before, tick: LAST }, before)).toEqual({ from: 462, ticks: 240 })
})

test("where a person moved it to, it stays, also when the tick is elsewhere", () => {
  const before = state(5, { from: 0, ticks: 240 })
  expect(rangeAfter({ ...before, range: { from: 300, ticks: 100 } }, before)).toEqual({ from: 300, ticks: 100 })
  expect(rangeAfter({ ...before, range: { from: 9000, ticks: 100 } }, before)).toEqual({ from: 602, ticks: 100 })
  const away = state(5, { from: 300, ticks: 100 })
  expect(rangeAfter({ ...away, selected: "0 0 0" }, away)).toBe(away.range)
})

test("another server of the same test keeps the part, another test starts anew", () => {
  const before = state(320, { from: 300, ticks: 100 })
  expect(rangeAfter({ ...state(320, before.range, { engine: "vanilla" }) }, before)).toBe(before.range)
  expect(rangeAfter({ ...state(0, before.range, { name: "two" }) }, before)).toEqual({ from: 0, ticks: 240 })
})

test("a run that grows stays whole until it is too long", () => {
  const before = state(12, wholeOf(12), { lastTick: 12 })
  expect(rangeAfter(state(20, before.range, { lastTick: 20 }), before)).toEqual({ from: 0, ticks: 21 })
  const long = state(239, wholeOf(239), { lastTick: 239 })
  expect(rangeAfter(state(240, long.range, { lastTick: 240 }), long).ticks).toBe(240)
})

test("zooming keeps the place under the pointer and ends at the run and at a few ticks", () => {
  expect(zoomed({ from: 0, ticks: 200 }, 0.5, 100, LAST)).toEqual({ from: 50, ticks: 100 })
  expect(zoomed({ from: 50, ticks: 100 }, 2, 100, LAST)).toEqual({ from: 0, ticks: 200 })
  expect(isWhole(zoomed({ from: 300, ticks: 200 }, 100, 350, LAST), LAST)).toBe(true)
  expect(zoomed({ from: 100, ticks: 10 }, 0.1, 105, LAST).ticks).toBe(8)
  expect(zoomed(wholeOf(4), 0.5, 2, 4)).toEqual({ from: 0, ticks: 5 })
  expect(zoomedAround({ from: 0, ticks: 100 }, 0.5, 400, LAST)).toEqual({ from: 25, ticks: 50 })
  expect(moved({ from: 10, ticks: 100 }, -50, LAST)).toEqual({ from: 0, ticks: 100 })
})
