import { mat4 } from "gl-matrix"
import { expect, test } from "vitest"
import type { Pos } from "../../src/protocol.ts"
import { Camera } from "../src/scene/camera.ts"
import { type Box, boxFaces, CORNERS, FLOATS } from "../src/scene/faces.ts"
import { rangesFrom } from "../src/scene/mesh.ts"
import { GROUPS, pack, putTriangles, QUAD_WORDS, WORDS } from "../src/scene/packed.ts"
import { Sharpness } from "../src/scene/sharpness.ts"
import { SIDES } from "../src/scene/sides.ts"
import { viewOf } from "../src/scene/view.ts"

const CUBE: Box = { from: [0, 0, 0], to: [1, 1, 1], color: [1, 0.5, 0.25] }
const TILE = [0.25, 0.5, 0.375, 0.625] as const

test("a packed face has the same corners, texture and colour, and stands with those of its side", () => {
  const faces = boxFaces([CUBE, { ...CUBE, from: [0.25, 0, 0.25], to: [0.75, 0.5, 0.75] }], [...TILE], {})
  const { words, quads, min, max } = pack(faces, true)
  expect(quads).toEqual([0, 2, 2, 2, 2, 2, 2])
  expect([min, max]).toEqual([[0, 0, 0], [1, 1, 1]])
  const floats = new Float32Array(words.buffer)
  const seen = Array.from({ length: words.length / WORDS }, (_, corner) => {
    const at = corner * WORDS
    const halves = [3, 4, 5].flatMap((word) => [words[at + word]! & 0xffff, words[at + word]! >>> 16]).map((value) => value / 2 ** 16)
    const color = [0, 10, 20].map((shift) => ((words[at + 6]! >>> shift) & 1023) / 1023)
    return [...floats.subarray(at, at + 3), ...halves, ...color].map((value) => Math.round(value * 500))
  })
  const wanted = Array.from({ length: faces.length / FLOATS }, (_, corner) => {
    const [x, y, z, u, v, u0, v0, u1, v1, r, g, b, light] = faces.subarray(corner * FLOATS, (corner + 1) * FLOATS) as unknown as number[]
    return [x!, y!, z!, u!, v!, u0!, v0!, u1!, v1!, r! * light!, g! * light!, b! * light!].map((value) => Math.round(value * 500))
  })
  // Shares are kept in steps of 1/1023, so the last place may differ.
  const missing = wanted.filter((corner) => !seen.some((other) => other.every((value, index) => Math.abs(value - corner[index]!) <= 1)))
  expect([seen.length, missing]).toEqual([wanted.length, []])
  for (const [side, { axis }] of SIDES.entries()) {
    const start = quads.slice(0, side + 1).reduce((sum, amount) => sum + amount, 0) * QUAD_WORDS
    const flat = Array.from({ length: CORNERS }, (_, corner) => floats[start + corner * WORDS + axis])
    expect(new Set(flat).size).toBe(1)
  }
})

test("without groups, the faces stay in the order in which they must be drawn", () => {
  const faces = boxFaces([CUBE], [...TILE], {})
  const { words, quads } = pack(faces, false)
  expect(quads).toEqual([6, 0, 0, 0, 0, 0, 0])
  const floats = new Float32Array(words.buffer)
  expect(Array.from({ length: 24 }, (_, corner) => [...floats.subarray(corner * WORDS, corner * WORDS + 3)])).toEqual(Array.from({ length: 24 }, (_, corner) => [...faces.subarray(corner * FLOATS, corner * FLOATS + 3)]))
})

test("only sides that are turned to the eye are drawn, with as few calls as possible", () => {
  // One slanted quad, and one on each side of a block at the origin.
  const mesh = { starts: Array.from({ length: GROUPS + 1 }, (_, group) => group), planes: SIDES.map(({ way }) => (way > 0 ? 1 : 0)) }
  const sidesFrom = (eye: Pos) => {
    const ranges = rangesFrom(eye, mesh)
    return ranges.flatMap((first, at) => (at % 2 === 0 ? Array.from({ length: ranges[at + 1]! }, (_, quad) => first + quad) : [])).map((group) => SIDES[group - 1]?.side ?? "slanted")
  }
  expect(sidesFrom([5, 5, 0.5])).toEqual(["slanted", "up", "east"])
  expect(rangesFrom([5, 5, 5], mesh)).toEqual([0, 4])
  expect(sidesFrom([-5, -5, -5])).toEqual(["slanted", "west", "north", "down"])
  expect(sidesFrom([0.5, 0.5, 0.5])).toEqual(["slanted"])
})

test("two triangles cover each quad", () => {
  const indices = new Uint32Array(14)
  putTriangles(2, 2, indices, 1)
  expect([...indices]).toEqual([0, 8, 9, 10, 8, 10, 11, 12, 13, 14, 12, 14, 15, 0])
})

test("boxes beside and behind the camera are out of its view", () => {
  const camera = new Camera()
  Object.assign(camera, { yaw: 0, pitch: 0, distance: 20 })
  const isSeen = viewOf(camera.matrix(1.5) as mat4)
  const box = (x: number, y: number, z: number) => isSeen({ min: [x, y, z], max: [x + 1, y + 1, z + 1] })
  expect(box(0, 0, 0)).toBe(true)
  expect(box(0, 0, -200)).toBe(true)
  expect(box(0, 0, 30)).toBe(false)
  expect([box(40, 0, 0), box(-40, 0, 0), box(0, 40, 0), box(0, -40, 0)]).toEqual([false, false, false, false])
  expect(isSeen({ min: [-100, -100, -100], max: [100, 100, 100] })).toBe(true)
  for (let turn = 0; turn < 40; turn++) {
    Object.assign(camera, { yaw: turn, pitch: Math.sin(turn) })
    const seen = viewOf(camera.matrix(1.5) as mat4)
    for (let x = -30; x <= 30; x += 5) {
      const pos: Pos = [x, (x * turn) % 13, (x * 7) % 11]
      const spot = camera.project(pos, 1.5)
      if (spot?.every((value) => Math.abs(value) < 1)) expect(seen({ min: pos, max: pos.map((value) => value + 1) as Pos })).toBe(true)
    }
  }
})

test("a moving picture loses pixels only when the card is too slow, and gets them back for another scene", () => {
  const sharpness = new Sharpness()
  const take = (milliseconds: number, times: number) => Array.from({ length: times }, () => sharpness.took(milliseconds))
  take(17, 96)
  take(200, 2)
  take(17, 4)
  expect(sharpness.moving).toBe(1)
  take(60, 6)
  expect(sharpness.moving).toBe(0.75)
  take(60, 60)
  expect(sharpness.moving).toBe(0.5)
  sharpness.forget()
  expect(sharpness.moving).toBe(1)
})
