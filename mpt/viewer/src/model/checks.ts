import type { RunFile, Source } from "../../../src/protocol.ts"

export interface JudgedCheck {
  name: string
  /** Undefined when the run ended before it. */
  got: { value: unknown; tick: number; source?: Source } | undefined
  /** Undefined when nothing with this name was expected here. */
  wanted: { value: unknown } | undefined
  /** `done` when there is nothing to compare with. */
  state: "done" | "pass" | "fail" | "not-reached"
}

/** The checks that the test itself wrote, compared one by one as `firstCheckDifference` in `mpt/src/result.ts` does. */
export function judgeChecks({ checks, comparison, outcome }: RunFile): JudgedCheck[] {
  const expected = comparison?.expectedChecks
  const seen = checks.map(({ name, value, tick, source }, index): JudgedCheck => {
    const wanted = expected?.[index]
    const isSame = outcome === "pass" || (wanted?.name === name && sameValue(wanted.value, value))
    return { name, got: { value, tick, ...(source && { source }) }, wanted: wanted?.name === name ? wanted : undefined, state: !expected ? "done" : isSame ? "pass" : "fail" }
  })
  return [...seen, ...(expected ?? []).slice(checks.length).map((wanted): JudgedCheck => ({ name: wanted.name, got: undefined, wanted, state: "not-reached" }))]
}

/** For values from JSON. The order of the keys of an object means nothing. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false
  const [left, right] = [Object.entries(a), new Map(Object.entries(b))]
  return left.length === right.size && left.every(([key, value]) => right.has(key) && sameValue(value, right.get(key)))
}
