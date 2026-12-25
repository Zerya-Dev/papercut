import { expect, test } from "vitest"
import { chanceOfDistance, compareSamples, firstDistributionDifference, LIMIT } from "./distribution.ts"

/** Deals the values out in every possible way. */
function counted(a: number[], b: number[]): number {
  const pooled = [...a, ...b]
  const distance = (first: number[], second: number[]) => {
    const share = (values: number[], limit: number) => values.filter((value) => value <= limit).length / values.length
    return Math.max(...pooled.map((value) => Math.abs(share(first, value) - share(second, value))))
  }
  const wanted = distance(a, b)
  let [all, far] = [0, 0]
  for (let bits = 0; bits < 2 ** pooled.length; bits++) {
    const first = pooled.filter((_, index) => (bits >> index) & 1)
    if (first.length !== a.length) continue
    all++
    if (distance(first, pooled.filter((_, index) => !((bits >> index) & 1))) >= wanted - 1e-9) far++
  }
  return far / all
}

test("the chance is the share of all deals that are at least as far apart", () => {
  for (const [a, b] of [
    [[1, 2, 3, 4], [3, 5, 6, 7, 8]],
    [[1, 1, 2, 2, 5], [2, 2, 2, 5, 5, 9]],
    [[1, 2, 3], [10, 11, 12, 13, 14, 15]],
    [[4, 4, 4], [4, 4, 4, 4]],
    [[1, 3, 5, 7, 9, 11], [2, 4, 6]],
  ] as [number[], number[]][]) {
    expect(chanceOfDistance(a, b)).toBeCloseTo(counted(a, b), 12)
    expect(chanceOfDistance(b, a)).toBeCloseTo(counted(a, b), 12)
  }
})

test("a slower mob is found, the same one is not", () => {
  const values = (count: number, shift: number) => Array.from({ length: count }, (_, index) => 50 + ((index * 7) % 20) + shift)
  const same = compareSamples([{ name: "ticks", values: values(200, 0) }], [{ name: "ticks", values: values(40, 1) }])
  expect(firstDistributionDifference(same, 0)).toBeUndefined()
  const slower = compareSamples([{ name: "ticks", values: values(200, 0) }], [{ name: "ticks", values: values(40, 12) }])
  expect(slower[0]!.p).toBeLessThan(LIMIT)
  expect(firstDistributionDifference(slower, 9)).toMatchObject({ tick: 9, where: 'check "ticks"', expected: "200 values from 50 to 69, median 60" })
})

test("a check without any value never matches", () => {
  expect(firstDistributionDifference(compareSamples([{ name: "ticks", values: [1] }], []), 0)).toBeDefined()
})
