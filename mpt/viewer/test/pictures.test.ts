import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { Idle, oncePerFrame } from "../src/frames.ts"
import { Pictures, stagesOf } from "../src/model/pictures.ts"

let frames: Map<number, () => void>
const nextFrame = () => {
  const due = [...frames.values()]
  frames.clear()
  for (const run of due) run()
}

beforeEach(() => {
  vi.useFakeTimers()
  frames = new Map()
  let last = 0
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (frames.set(++last, run), last))
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test("many turns of the wheel in one frame are one step", () => {
  const run = vi.fn()
  const input = oncePerFrame(run)
  for (const place of [1, 2, 3]) input.ask(place)
  expect(run).not.toHaveBeenCalled()
  nextFrame()
  expect(run.mock.calls).toEqual([[3]])
  nextFrame()
  expect(run).toHaveBeenCalledTimes(1)
  input.ask(4)
  input.flush()
  input.flush()
  input.ask(5)
  input.drop()
  nextFrame()
  expect(run.mock.calls).toEqual([[3], [4]])
})

test("nothing is painted while the zoom goes on, and later only what is missing now", () => {
  const painted: string[] = []
  const pictures = new Pictures<string>(String, (_, tick, size) => painted.push(`${tick} ${size}`))
  const idle = new Idle()
  const show = (ticks: number[], size = 58) => {
    for (const tick of ticks) pictures.at(tick)
    idle.start(pictures.missing(ticks, size), false)
  }
  const rest = () => {
    vi.advanceTimersByTime(200)
    while (frames.size > 0) nextFrame()
  }
  show([1, 2])
  vi.advanceTimersByTime(20)
  show([2, 3])
  expect(painted).toEqual([])
  rest()
  expect(painted).toEqual(["2 58", "3 58"])
  show([1, 2, 3])
  rest()
  show([3, 2])
  rest()
  expect(painted).toEqual(["2 58", "3 58", "1 58"])
  show([3], 80)
  rest()
  expect(painted.slice(3)).toEqual(["3 80"])
  pictures.outdate()
  show([3], 80)
  rest()
  expect(painted.slice(4)).toEqual(["3 80"])
})

test("a picture that takes long goes on in the next frame, and new work comes before it", () => {
  const painted: number[] = []
  let left = 3
  const pictures = new Pictures<string>(String, (_, tick) => (tick === 1 && --left > 0 ? false : painted.push(tick)))
  const idle = new Idle()
  const show = (ticks: number[]) => {
    for (const tick of ticks) pictures.at(tick)
    idle.start(pictures.missing(ticks, 58), true)
  }
  show([1, 2])
  nextFrame()
  nextFrame()
  expect(painted).toEqual([])
  nextFrame()
  expect(painted).toEqual([1, 2])
  left = 3
  pictures.outdate()
  show([1, 2])
  nextFrame()
  show([2])
  while (frames.size > 0) nextFrame()
  expect(painted).toEqual([1, 2, 2])
})

test("a new picture looks like the nearest one that is painted", () => {
  const pictures = new Pictures<string>((tick, like) => `${tick} like ${like?.split(" ")[0]}`, () => {})
  expect(pictures.at(10)).toBe("10 like undefined")
  expect(pictures.at(20)).toBe("20 like undefined")
  for (const paint of pictures.missing([10, 20], 58)) paint()
  expect(pictures.at(14)).toBe("14 like 10")
  expect(pictures.at(16)).toBe("16 like 20")
  expect(pictures.at(14)).toBe("14 like 10")
})

const ALL = Array.from({ length: 1459 }, (_, index) => index + 1)
const ticksIn = (from: number, ticks: number, changed = ALL, difference?: number) => stagesOf(changed, difference, { from, ticks }, 1000, 87).map(({ tick }) => tick)

test("showing more ticks needs no new pictures, and moving keeps those in sight", () => {
  const close = new Set(ticksIn(0, 200))
  const far = ticksIn(0, 400).filter((tick) => tick < 200)
  expect(far.length).toBeGreaterThan(5)
  expect(far.filter((tick) => !close.has(tick))).toEqual([])
  const moved = new Set(ticksIn(50, 200))
  expect([...close].filter((tick) => tick >= 56 && !moved.has(tick))).toEqual([])
})

test("every picture has room, and the one with the first difference stays", () => {
  const stages = stagesOf([1, 30, 31, 32, 90], 31, { from: 0, ticks: 100 }, 400, 87)
  expect(stages.map(({ tick }) => tick)).toEqual([1, 31, 90])
  expect(stages.every(({ room }) => room >= 32)).toBe(true)
  expect(ticksIn(0, 14, [1, 3, 4, 13])).toEqual([1, 3, 4, 13])
  expect(ticksIn(100, 50, [1, 20])).toEqual([])
})
