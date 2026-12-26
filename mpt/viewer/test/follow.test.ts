import { expect, test } from "vitest"
import { timeline } from "@mpt/scene/time"
import type { Event } from "../../src/protocol.ts"
import { boundsWith, followed } from "../src/model/follow.ts"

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

test("the camera sees entities near the blocks, and one that falls out of the world does not make the scene tiny", () => {
  const blocks = { min: [0, 0, 0], max: [3, 1, 3] } as Parameters<typeof boundsWith>[0]
  expect(boundsWith(blocks, [[1.5, 4.2, 1.5]])).toEqual({ min: [0, 0, 0], max: [3, 5, 3] })
  expect(boundsWith(blocks, [[1.5, 25, 1.5]]).max[1]).toBe(26)
  expect(boundsWith(blocks, [[1.5, -60, 1.5]])).toEqual(blocks)
})
