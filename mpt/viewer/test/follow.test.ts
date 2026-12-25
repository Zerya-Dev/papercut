import { expect, test } from "vitest"
import type { Event } from "../../src/protocol.ts"
import { followed } from "../src/model/follow.ts"
import { timeline } from "../src/model/world.ts"

/** One block that moves a step every ten ticks. */
const flight = (length: number): Event[] =>
  Array.from({ length }, (_, x): Event[] => [
    { tick: 10 * x + 5, kind: "block", pos: [x, 0, 0], state: "air" },
    { tick: 10 * x + 5, kind: "block", pos: [x + 1, 0, 0], state: "slime_block" },
  ]).flat()
const start = [{ pos: [0, 0, 0] as [number, number, number], state: "slime_block" }]

test("a long flight is followed, always from the same distance", () => {
  const follow = followed([timeline(start, flight(300))])!
  const [early, late] = [follow(1000), follow(2000)]
  expect(late.min[0] - early.min[0]).toBe(100)
  expect(late.max[0] - late.min[0]).toBe(early.max[0] - early.min[0])
  expect(follow(0).min[0]).toBeLessThan(2)
})

test("a scene that changes everywhere or is short is shown as a whole", () => {
  expect(followed([timeline(start, flight(20))])).toBeUndefined()
  const everywhere = flight(300).map((event) => ({ ...event, tick: 5 }))
  expect(followed([timeline(start, everywhere)])).toBeUndefined()
})
