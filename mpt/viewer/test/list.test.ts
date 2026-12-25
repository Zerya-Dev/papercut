import { describe, expect, test } from "vitest"
import type { Outcome } from "../../src/protocol.ts"
import type { RunEntry } from "../shared/api.ts"
import { catalog } from "../src/model/catalog.ts"
import { countKinds, families, type Filter, type Kind, NO_FILTER, sections } from "../src/model/list.ts"
import { readName } from "../src/model/name.ts"

const NAMES = [
  "redstone wire: update order when clicked (south before west)",
  "redstone wire: update order when clicked (north before east)",
  "redstone wire: climbs glass",
  "walker: kicks five blocks ahead, stops at the sixth (east)",
  "walker: kicks five blocks ahead, stops at the sixth (north)",
  "comparator: side weaker, then stronger than back (compare)",
  "comparator: side weaker, then stronger than back (subtract)",
  "comparator: reads a chest",
  "a name without a subject",
]
const FILE = "mpt/tests/piston-order.test.ts"
const listed = NAMES.map((name) => ({ file: FILE, name }))
const tests = { runner: true as const, engines: ["papercut", "vanilla", "pumpkin"], tests: listed }

const run = (name: string, engine: string, outcome: Outcome, more: { before?: Outcome; blocks?: string[] } = {}): RunEntry =>
  ({ id: `${name} ${engine}`, modified: 1, file: FILE, name, engine, engineVersion: "1", minecraft: "1", outcome, lastTick: 1, changes: 1, blocks: [], ...more })

const RUNS = [
  run(NAMES[0]!, "papercut", "pass", { blocks: ["redstone_wire"] }),
  run(NAMES[1]!, "papercut", "fail"),
  run(NAMES[2]!, "papercut", "pass", { before: "fail" }),
  run(NAMES[3]!, "papercut", "pass", { blocks: ["slime_block", "redstone_wire"] }),
  run(NAMES[4]!, "papercut", "pass"),
  run(NAMES[7]!, "papercut", "unsupported"),
  run(NAMES[0]!, "pumpkin", "fail"),
  run(NAMES[7]!, "vanilla", "pass"),
]
const all = catalog(tests, RUNS)
const show = (filter: Partial<Filter> = {}) => sections(all, { ...NO_FILTER, ...filter }).map(({ id, tests }) => [id, tests.length])
const kinds = (...names: Kind[]) => ({ kinds: new Set(names) })

describe("a name", () => {
  test.each([
    [NAMES[0]!, { subject: "redstone wire", statement: "update order when clicked", variant: "south before west" }],
    [NAMES[3]!, { subject: "walker", statement: "kicks five blocks ahead, stops at the sixth", variant: "east" }],
    ["button: powers its block (face=wall,facing=west)", { subject: "button", statement: "powers its block", variant: "face=wall,facing=west" }],
    [NAMES[2]!, { subject: "redstone wire", statement: "climbs glass" }],
    [NAMES[8]!, { subject: "piston order", statement: NAMES[8]! }],
    ["one of three (north)", { subject: "piston order", statement: "one of three", variant: "north" }],
    ["minecraft:stone in the way", { subject: "piston order", statement: "minecraft:stone in the way" }],
    ["a door (left: open) turns", { subject: "piston order", statement: "a door (left: open) turns" }],
  ])("%s", (name, parts) => expect(readName({ file: FILE, name })).toEqual(parts))
})

describe("the list", () => {
  test("shows one server, with what needs attention first and what cannot run last", () => {
    expect(show()).toEqual([["failed", 1], ["changed", 1], ["subject comparator", 2], ["subject piston order", 1], ["subject redstone wire", 1], ["subject walker", 2], ["unsupported", 1]])
  })

  test("folds tests that differ only in the bracket", () => {
    const walker = sections(all, NO_FILTER).find(({ subject }) => subject === "walker")!
    expect(families(walker.tests).map((family) => family.map(({ variant }) => variant))).toEqual([["east", "north"]])
    expect(families(catalog(tests, []).tests).map(({ length }) => length)).toEqual([2, 1, 2, 2, 1, 1])
  })

  test("puts what broke just now before what has failed for longer", () => {
    const runs = [run(NAMES[1]!, "papercut", "fail"), run(NAMES[7]!, "papercut", "fail", { before: "pass" })]
    expect(sections(catalog(tests, runs), NO_FILTER)[0]!.tests.map(({ name }) => name)).toEqual([NAMES[7], NAMES[1]])
  })

  test("compares all servers when asked", () => {
    expect(show({ compare: true })).toEqual([["failed", 2], ["changed", 1], ["subject comparator", 3], ["subject piston order", 1], ["subject walker", 2]])
  })

  test("shows another server", () => {
    expect(show({ engine: "pumpkin", ...kinds("failed") })).toEqual([["failed", 1]])
    expect(show({ engine: "gone" })).toEqual(show())
  })

  test("finds subjects, files and blocks, also those that are only in the scene", () => {
    expect(show({ text: "WALKER five" })).toEqual([["subject walker", 2]])
    expect(show({ text: "piston-order glass" })).toEqual([["changed", 1]])
    expect(show({ text: "slime block" })).toEqual([["in-scene", 1]])
    expect(show({ text: "redstone_wire" })).toEqual([["failed", 1], ["changed", 1], ["subject redstone wire", 1], ["in-scene", 1]])
    expect(show({ text: "nothing like this" })).toEqual([])
  })

  test("counts and filters by kind", () => {
    expect(Object.fromEntries(countKinds(all, NO_FILTER))).toEqual({ failed: 1, changed: 1, passed: 3, unsupported: 1, "not-run": 3 })
    expect(show(kinds("changed", "unsupported"))).toEqual([["changed", 1], ["unsupported", 1]])
  })
})
