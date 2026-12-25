import { isDeepStrictEqual } from "node:util"
import { expect, test } from "vitest"
import type { RunFile } from "../../src/protocol.ts"
import { judgeChecks, sameValue } from "../src/model/checks.ts"
import { stepsOf } from "../src/model/steps.ts"

const VALUES = [null, 0, 1, "1", "", true, [], {}, [1, 2], [2, 1], { 0: 1 }, [1], { a: 1, b: [0, { c: 2 }] }, { b: [0, { c: 2 }], a: 1 }, { a: 1 }, { a: null }, { b: 1 }, { a: 1, b: [0, { c: 3 }] }]

test("values are the same exactly when the runner says so", () => {
  for (const a of VALUES) for (const b of VALUES) expect(sameValue(a, b), `${JSON.stringify(a)} and ${JSON.stringify(b)}`).toBe(isDeepStrictEqual(a, b))
})

const run = (outcome: RunFile["outcome"], expected: unknown, ...more: { name: string; value: unknown }[]) => ({
  outcome, scene: [], operations: [], observed: {}, lastTick: 3,
  checks: [{ tick: 2, name: "received", value: { chunks: 637, center: [0, 0] } }, { tick: 3, name: "received", value: 5 }],
  comparison: { equal: outcome === "pass", expected: {}, expectedChecks: [{ name: "received", value: expected }, { name: "received", value: 5 }, ...more] },
}) as unknown as RunFile

test("another order of the keys is no difference, and a run that passed never shows a failed step", () => {
  const passed = run("pass", { center: [0, 0], chunks: 637 })
  expect(judgeChecks(passed).map(({ state }) => state)).toEqual(["pass", "pass"])
  expect(stepsOf(passed, []).some(({ state }) => state === "fail")).toBe(false)
  expect(judgeChecks({ ...passed, outcome: "fail" }).map(({ state }) => state)).toEqual(["pass", "pass"])
})

test("checks of the same name are told apart by their place", () => {
  expect(judgeChecks(run("fail", { center: [0, 1], chunks: 637 }, { name: "last", value: 1 })).map(({ state }) => state)).toEqual(["fail", "pass", "not-reached"])
})
