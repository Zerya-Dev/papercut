import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterAll, expect, test, vi } from "vitest"
import { Gaps } from "./gaps.ts"
import { DEFAULT_TESTS } from "./paths.ts"
import type { Outcome } from "./protocol.ts"

const folder = mkdtempSync(join(tmpdir(), "mpt-gaps-"))
afterAll(() => rmSync(folder, { recursive: true }))

const listed = (tests: string[], from: string) => {
  writeFileSync(join(folder, "gaps.txt"), tests.join("\n"))
  writeFileSync(join(folder, "engines.json"), JSON.stringify({ some: { server: ["node"], player: ["node"], unsupported: "gaps.txt" } }))
  vi.stubEnv("MPT_ENGINES", join(folder, "engines.json"))
  return new Gaps(["some"], from, true).problems([])
}

test("a list may name tests of several folders, and each run looks only at its own", () => {
  const saving = join(dirname(DEFAULT_TESTS), "saving")
  const tests = ["blocks.test.ts > gone", "saving/world.test.ts > gone", "nowhere.test.ts > gone"]
  const missing = (test: string) => `remove "${test}" from gaps.txt: there is no such test`
  expect(listed(tests, DEFAULT_TESTS)).toEqual([missing(tests[0]!), missing(tests[2]!)])
  expect(listed(tests, saving)).toEqual([missing(tests[1]!)])
})

test("a known failure without a test is a mistake too", () => {
  expect(listed(["fails: blocks.test.ts > gone"], DEFAULT_TESTS)).toEqual([`remove "fails: blocks.test.ts > gone" from gaps.txt: there is no such test`])
})

test("only a fail is known on a line with fails:, and only unsupported without it", () => {
  listed(["fails: a.test.ts > broken", "a.test.ts > missing"], folder)
  const gaps = new Gaps(["some"], folder, true)
  const isKnown = (name: string, outcome: Outcome) => gaps.isKnown({ file: join(folder, "a.test.ts"), name, report: { outcome, engine: "some", runFile: "" } })
  const outcomes: Outcome[] = ["fail", "flaky", "error", "unsupported"]
  expect(outcomes.filter((outcome) => isKnown("broken", outcome))).toEqual(["fail"])
  expect(outcomes.filter((outcome) => isKnown("missing", outcome))).toEqual(["unsupported"])
})
