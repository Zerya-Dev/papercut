import { expect, test } from "vitest"
import { numbersWithRoom } from "../src/scene/labels.ts"

const along = (pixels: number) => (value: number) => ({ text: String(value), x: value * pixels, y: 0 })

test("numbers that would lie on each other are left out in even steps", () => {
  const shown = (pixels: number, from = 0, to = 20) => numbersWithRoom(from, to, along(pixels), []).map(({ text }) => Number(text))
  expect(shown(30, 0, 5)).toEqual([0, 1, 2, 3, 4])
  expect(shown(12, -3, 7)).toEqual([-2, 0, 2, 4, 6])
  expect(shown(3)).toEqual([0, 10])
  expect(shown(3, -500, 500).every((value) => value % 20 === 0)).toBe(true)
})

test("a number does not cover what already stands there, or one behind the camera", () => {
  const taken = [{ text: "x", x: 62, y: 5 }]
  expect(numbersWithRoom(0, 4, along(30), taken).map(({ text }) => text)).toEqual(["0", "1", "3"])
  expect(numbersWithRoom(0, 4, (value) => (value > 1 ? undefined : along(30)(value)), []).length).toBe(2)
})
