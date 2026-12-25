import type { Difference, Distribution } from "./protocol.ts"

/** Fixed before any run, see "Repeated tests" in docs/protocol.md. */
const SUITE_ERROR = 0.001
const CHECKS_IN_SUITE = 1000
export const LIMIT = SUITE_ERROR / CHECKS_IN_SUITE

export interface Sample {
  name: string
  values: number[]
}

/**
 * The exact two-sided Kolmogorov-Smirnov test: how often two samples would be at least this far apart if all values,
 * with their ties, were dealt out at random. It walks through every order in which the values can be dealt.
 */
export function chanceOfDistance(a: readonly number[], b: readonly number[]): number {
  const [m, n] = [a.length, b.length]
  const pooled = [...a, ...b].sort((x, y) => x - y)
  const endsValue = (count: number) => count === m + n || pooled[count - 1] !== pooled[count]
  // Whole numbers, so that equal distances stay equal.
  const apart = (i: number, j: number) => Math.abs(i * n - j * m)
  const below = (values: readonly number[], limit: number) => values.filter((value) => value <= limit).length
  const distance = Math.max(...pooled.map((value) => apart(below(a, value), below(b, value))))
  const reached = (i: number, j: number) => endsValue(i + j) && apart(i, j) >= distance
  if (distance === 0) return 1

  const row = new Array<number>(n + 1).fill(0)
  row[0] = 1
  for (let j = 1; j <= n; j++) row[j] = reached(0, j) ? 0 : row[j - 1]!
  for (let i = 1; i <= m; i++) {
    row[0] = reached(i, 0) ? 0 : (row[0]! * i) / (i + n)
    for (let j = 1; j <= n; j++) row[j] = reached(i, j) ? 0 : (row[j]! * i) / (i + n) + row[j - 1]!
  }
  return Math.max(0, 1 - row[n]!)
}

/** Compares every check, `expected` being the recorded side. */
export function compareSamples(expected: readonly Sample[], actual: readonly Sample[]): Distribution[] {
  return expected.map(({ name, values }) => {
    const other = actual.find((sample) => sample.name === name)?.values ?? []
    return { name, expected: values, actual: other, p: other.length ? chanceOfDistance(values, other) : 0, limit: LIMIT }
  })
}

export function firstDistributionDifference(distributions: readonly Distribution[], tick: number): Difference | undefined {
  const different = distributions.find(({ p, limit }) => p < limit)
  if (!different) return undefined
  const { name, expected, actual, p } = different
  return { tick, where: `check "${name}"`, expected: summary(expected), actual: `${summary(actual)}, chance ${p.toExponential(1)}` }
}

function summary(values: readonly number[]): string {
  if (!values.length) return "no values"
  const sorted = values.toSorted((a, b) => a - b)
  const at = (part: number) => sorted[Math.round(part * (sorted.length - 1))]!
  return `${values.length} values from ${at(0)} to ${at(1)}, median ${at(0.5)}`
}
