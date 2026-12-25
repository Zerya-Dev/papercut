import { join } from "node:path"
import { expect, test } from "vitest"
import { DEFAULT_TESTS } from "../paths.ts"
import { BEATS, collectBenches, INSTRUMENTS, ring } from "./bench.ts"

test("a file is loaded for its benches in full size, without its tests", async () => {
  const benches = await collectBenches(() => import(join(DEFAULT_TESTS, "speed.test.ts")))
  expect(benches.map(({ name, players }) => [name, players.length])).toEqual([
    ["bench: idle server", 10],
    ["bench: field of redstone clocks", 10],
    ["bench: players clicking and placing blocks", 20],
  ])
  expect(benches[1]!.size).toMatchObject({ layers: 4 })
})

test("the beat watches one torch and four repeaters", () => {
  const blocks = BEATS.map((pos) => INSTRUMENTS[pos]!.replace(/\[.*/, "")).sort()
  expect(blocks).toEqual(["redstone_wall_torch", "repeater", "repeater", "repeater", "repeater"])
})

test("a mirrored ring faces the other way", () => {
  expect(ring(0, 1, 0, true)).toMatchObject({ "-1 1 0": "redstone_wall_torch[facing=west,lit=false]", "-2 1 0": "repeater[facing=east]" })
})
