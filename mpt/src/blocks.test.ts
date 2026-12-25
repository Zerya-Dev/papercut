import { expect, test } from "vitest"
import { matches, normalizeState, parsePlace, parsePos } from "./blocks.ts"

test("normalizes the prefix, the spaces and the order of properties", () => {
  expect(normalizeState("minecraft:lever[powered=true, face=floor]")).toBe("lever[face=floor,powered=true]")
  expect(normalizeState("stone[]")).toBe("stone")
})

test("refuses text that is not a block or a position", () => {
  for (const text of ["", "Stone", "lever[face]", "lever[face=floor", "lever[=floor]"]) expect(() => normalizeState(text)).toThrow("not a block")
  for (const text of ["1 2", "1 2 3.5", "a b c", "1  2 3"]) expect(() => parsePos(text)).toThrow("not a block position")
  expect(parsePlace("0.5 -1 2")).toEqual([0.5, -1, 2])
})

test("a wanted block matches when everything it names is there", () => {
  const seen = "lever[face=floor,facing=north,powered=false]"
  expect(matches("lever", seen)).toBe(true)
  expect(matches("lever[face=floor]", seen)).toBe(true)
  expect(matches("lever[face=wall]", seen)).toBe(false)
  expect(matches("lever[color=red]", seen)).toBe(false)
  expect(matches("stone", seen)).toBe(false)
})
