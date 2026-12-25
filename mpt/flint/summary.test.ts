import { expect, test } from "vitest"
import type { Outcome } from "../src/protocol.ts"
import { type Result, summary } from "./summary.ts"

const result = (path: string, outcome: Outcome, reason?: string): Result => ({
  path,
  minecraft: "26.4.1",
  report: { outcome, runFile: "/runs/a.json", ...(reason && { reason }) } as Result["report"],
})

test("failures are shown one by one, and refused commands are counted by their answer", () => {
  const text = summary(
    [
      result("redstone/a", "fail", "at 2: 0 1 0: expected fire, got air"),
      result("redstone/b", "pass"),
      result("fluids/c", "unsupported", '/setblock 1 64 1 water[level=0] answered "No water[level=0] yet"'),
      result("fluids/d", "unsupported", '/setblock 2 64 9 water[level=7] answered "No water[level=7] yet"'),
    ],
    "papercut",
    1,
    1500,
  )
  expect(text).toContain("fail: redstone/a\n  at 2: 0 1 0: expected fire, got air")
  expect(text).toContain("    2  /setblock: No water yet")
  expect(text).toMatch(/^fluids +2 unsupported$/m)
  expect(text.split("\n").at(-1)).toBe("1 pass, 1 fail, 2 unsupported, 1 outdated not run, Flint's tests on papercut in 1.5 s")
})
