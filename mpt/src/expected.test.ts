import { expect, test } from "vitest"
import { type Expected, expectedPath, formatExpected, parseExpected } from "./expected.ts"

const lamp: Expected = {
  source: "vanilla 26.4.1 (build, 1)",
  minecraft: "26.4.1",
  scene: [{ pos: [0, -1, 0], state: "redstone_lamp[lit=false]" }],
  changes: {
    Alex: [{ tick: 3, kind: "block", pos: [0, -1, 0], state: "redstone_lamp[lit=true]" }],
    Sam: [{ tick: 3, kind: "block", pos: [0, -1, 0], state: "redstone_lamp[lit=true]" }],
    Zoe: [],
  },
  checks: [],
}
const checks: Expected = { ...lamp, changes: {}, checks: [{ name: 'a "quoted"  name', value: { ticks: [1, 2], text: "x  y" } }] }

test("reads back what it wrote", () => {
  const tests = new Map([["scene of a test", lamp], ["checks", checks]])
  expect(parseExpected(formatExpected(tests))).toEqual(tests)
})

test("players who saw the same share their lines", () => {
  expect(formatExpected(new Map([["lamp", lamp]]))).toBe(`# Recorded by "mpt record". Do not edit by hand.

test lamp
from vanilla 26.4.1 (build, 1), minecraft 26.4.1
scene
  0 -1 0  redstone_lamp[lit=false]
seen by Alex, Sam
  tick 3  0 -1 0  redstone_lamp[lit=true]
seen by Zoe
`)
})

test("names the line it cannot read", () => {
  expect(() => parseExpected("test a\nscene\n  0 0  stone\n", "a.expected")).toThrow("a.expected:3")
  expect(() => parseExpected("<<<<<<< ours\n", "a.expected")).toThrow("a.expected:1")
})

test("the file lies next to its test", () => {
  expect(expectedPath("/x/redstone.test.ts")).toBe("/x/redstone.expected")
  expect(expectedPath("/x/lamp.ts")).toBe("/x/lamp.expected")
})
