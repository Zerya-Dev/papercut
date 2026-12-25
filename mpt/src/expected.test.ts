import { expect, test } from "vitest"
import { type Expected, expectedPath, formatExpected, parseExpected, toExpected } from "./expected.ts"
import type { Hello, Pos } from "./protocol.ts"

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

const BLOCKS = ["stone", "dirt", "sand", "clay", "torch", "ladder", "rail", "snow"]
const becomes = Object.fromEntries(BLOCKS.map((name, index) => [name, index < 4 ? "stays" : "air after 0"]))

test("a table has one line for each text", () => {
  const tests = new Map([["table", { ...checks, checks: [{ name: "becomes", value: becomes }, ...checks.checks] }]])
  const text = formatExpected(tests)
  expect(text).toContain(`checks
  "becomes"
    "air after 0"  ladder rail snow torch
    "stays"  clay dirt sand stone
`)
  expect(parseExpected(text)).toEqual(tests)
})

test("a large scene of a test with checks or samples is kept as a hash", () => {
  const hello: Hello = { engine: "vanilla", engineVersion: "26.4.1 (build, 1)", extensions: [], minecraft: "26.4.1", protocol: 1, capabilities: [] }
  const scene = Array.from({ length: 101 }, (_, x) => ({ pos: [x, 0, 0] as Pos, state: "stone" }))
  const large = toExpected(hello, { scene, changes: {}, checks: checks.checks })
  expect(large.scene).toEqual([])
  expect(large.sceneHash).toMatch(/^101 blocks [0-9a-f]{16}$/)
  const tests = new Map([["large", large]])
  expect(parseExpected(formatExpected(tests))).toEqual(tests)
  expect(toExpected(hello, { scene, changes: {}, checks: [], samples: [{ name: "grown", values: [1, 2] }] }).sceneHash).toBe(large.sceneHash)
  expect(toExpected(hello, { scene, changes: {}, checks: [] }).scene).toHaveLength(101)
})

test("names the line it cannot read", () => {
  expect(() => parseExpected("test a\nscene\n  0 0  stone\n", "a.expected")).toThrow("a.expected:3")
  expect(() => parseExpected("<<<<<<< ours\n", "a.expected")).toThrow("a.expected:1")
})

test("the file lies next to its test", () => {
  expect(expectedPath("/x/redstone.test.ts")).toBe("/x/redstone.expected")
  expect(expectedPath("/x/lamp.ts")).toBe("/x/lamp.expected")
})
