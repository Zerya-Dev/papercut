export type Verdict = "better" | "worse" | "no visible difference"

export interface Comparison {
  verdict: Verdict
  /** The middle of the ratios of single rounds: 1.2 is 20 percent more than the base. */
  ratio: number
  /** Holds the true ratio with 99 percent confidence, whatever the noise looks like. */
  from: number
  to: number
}

export interface Metric {
  name: string
  unit: string
  digits: number
  /** A smaller difference than this does not matter to anybody, in the unit of the metric. */
  matters: number
  moreIsBetter?: boolean
}

const CONFIDENCE = 0.99
/** Below this, not even equal signs in all rounds give the wanted confidence. */
export const FEWEST_ROUNDS = 8

export function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2
}

export function percentile(values: readonly number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]!
}

/** The range of the sorted values that holds the true median. */
export function confident(values: readonly number[]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b)
  const n = sorted.length
  let cut = 0
  let combinations = 1
  let outside = 2 / 2 ** n
  while (outside <= 1 - CONFIDENCE) {
    cut++
    combinations = (combinations * (n - cut + 1)) / cut
    outside += (2 * combinations) / 2 ** n
  }
  cut = Math.max(cut - 1, 0)
  return [sorted[cut]!, sorted[n - 1 - cut]!]
}

/** Compares values of the same rounds. `least` is the smallest share that counts as a difference. */
export function compare(base: readonly number[], other: readonly number[], metric: Metric, least: number): Comparison {
  // A tiny base would turn noise into a large ratio.
  const floor = metric.matters
  const ratios = base.map((value, round) => Math.max(other[round]!, floor) / Math.max(value, floor))
  const ratio = middle(ratios)
  const [from, to] = confident(ratios)
  const differences = base.map((value, round) => other[round]! - value)
  const [low, high] = confident(differences)
  const enough = base.length >= FEWEST_ROUNDS && Math.abs(middle(differences)) >= metric.matters
  const more = enough && from > 1 && low > 0 && ratio >= 1 + least
  const less = enough && to < 1 && high < 0 && ratio <= 1 / (1 + least)
  const verdict = !more && !less ? "no visible difference" : more === Boolean(metric.moreIsBetter) ? "better" : "worse"
  return { verdict, ratio, from, to }
}
