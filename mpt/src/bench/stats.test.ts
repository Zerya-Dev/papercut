import { expect, test } from "vitest"
import { compare, confident, FEWEST_ROUNDS, middle, percentile, type Metric } from "./stats.ts"

const CPU: Metric = { name: "CPU", unit: "ms", digits: 1, matters: 0.2 }

/** The same numbers in every run. */
function noise(seed: number): () => number {
  let state = seed
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 2 ** 32
  }
}

/** Rounds on a busy machine: 30 percent up or down, and one in ten takes twice as long. */
function rounds(random: () => number, cost: number, count = FEWEST_ROUNDS): number[] {
  return Array.from({ length: count }, () => cost * (0.7 + 0.6 * random()) * (random() < 0.1 ? 2 : 1))
}

test("the middle, a share and the range that holds the true middle", () => {
  expect(middle([3, 1, 2])).toBe(2)
  expect(middle([4, 1, 2, 3])).toBe(2.5)
  expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10)
  expect(confident([8, 1, 2, 3, 4, 5, 6, 7])).toEqual([1, 8])
  expect(confident(Array.from({ length: 20 }, (_, index) => index))).toEqual([3, 16])
})

test("a server against itself almost never differs", () => {
  const random = noise(1)
  let wrong = 0
  for (let run = 0; run < 2000; run++) {
    if (compare(rounds(random, 5), rounds(random, 5), CPU, 0.25).verdict !== "no visible difference") wrong++
  }
  expect(wrong).toBeLessThan(2000 * 0.01)
})

test("a server that needs twice as much is noticed, in both directions", () => {
  const random = noise(2)
  let [slower, faster] = [0, 0]
  for (let run = 0; run < 500; run++) {
    if (compare(rounds(random, 5, 20), rounds(random, 10, 20), CPU, 0.25).verdict === "worse") slower++
    if (compare(rounds(random, 10, 20), rounds(random, 5, 20), CPU, 0.25).verdict === "better") faster++
  }
  expect(slower).toBeGreaterThan(490)
  expect(faster).toBeGreaterThan(490)
})

test("more is better for ticks per second", () => {
  const ticks: Metric = { name: "ticks", unit: "", digits: 1, matters: 0.5, moreIsBetter: true }
  expect(compare(Array(8).fill(20), Array(8).fill(10), ticks, 0.25).verdict).toBe("worse")
  expect(compare(Array(8).fill(10), Array(8).fill(20), ticks, 0.25).verdict).toBe("better")
})

test("a difference that matters to nobody, or comes from too few rounds, is none", () => {
  expect(compare(Array(8).fill(0.01), Array(8).fill(0.1), CPU, 0.25).verdict).toBe("no visible difference")
  expect(compare(Array(7).fill(5), Array(7).fill(50), CPU, 0.25).verdict).toBe("no visible difference")
  expect(compare(Array(8).fill(5), Array(8).fill(6), CPU, 0.25).verdict).toBe("no visible difference")
})
