import { mat4 } from "gl-matrix"
import { expect, test } from "vitest"
import type { Atlas } from "../src/draw/atlas.ts"
import { Entities } from "../src/draw/entities.ts"
import { boxFaces, type Rgb } from "../src/draw/faces.ts"
import type { Look, Looks } from "../src/draw/looks.ts"
import { type ModelPart, ModelShapes } from "../src/draw/model.ts"
import { pack, QUAD_WORDS, WORDS } from "../src/draw/packed.ts"
import { Collected, shapeOf } from "../src/draw/shape.ts"
import type { Entity } from "../src/time/index.ts"

const TILE = [0, 0, 1, 1] as [number, number, number, number]
const CUBE = boxFaces([{ from: [0, 0, 0], to: [1, 1, 1], color: [1, 1, 1] }], TILE, {})
const EMPTY = pack(new Float32Array(), false)
const looks = {
  atlas: { tile: TILE, textures: new Map() } as unknown as Atlas,
  of: () => ({ faces: () => ({ solid: pack(CUBE, true), seeThrough: EMPTY }) }) as unknown as Look,
  item: (name: string) => (name === "stick" ? boxFaces([{ from: [-0.1, -0.1, -0.1], to: [0.1, 0.1, 0.1], color: [1, 1, 1] }], TILE, {}) : undefined),
} as unknown as Looks

const entity = (more: Partial<Entity>): Entity => ({
  name: "cow", type: "cow", pos: [2, 5, -3], velocity: [0, 0, 0], yaw: 0, pitch: 0, head: 0, body: 0, ground: true, walk: { position: 0, speed: 0 }, pose: "standing",
  flags: [], health: undefined, baby: false, variant: undefined, items: {}, block: undefined, age: 0, sinceHurt: undefined, sinceSwing: undefined, sinceDeath: undefined, isRecorded: true, ...more,
})

function corners(words: Uint32Array): Rgb[] {
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  return Array.from({ length: words.length / WORDS }, (_, corner) => [...floats.subarray(corner * WORDS, corner * WORDS + 3)].map((value) => Number(value.toFixed(3))) as Rgb)
}

function reach(words: Uint32Array): [min: Rgb, max: Rgb] {
  const all = corners(words)
  return [Math.min, Math.max].map((most) => [0, 1, 2].map((axis) => most(...all.map((corner) => corner[axis]!)))) as [Rgb, Rgb]
}

/** Whether every quad shows its front to somebody outside of a shape around `middle`. */
function looksOutside(words: Uint32Array, middle: Rgb): boolean {
  const all = corners(words)
  return Array.from({ length: words.length / QUAD_WORDS }, (_, quad) => all.slice(quad * 4, quad * 4 + 4)).every(([a, b, c]) => {
    const [s, t] = [b!, c!].map((other) => other.map((value, axis) => value - a![axis]!)) as [Rgb, Rgb]
    const normal = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]]
    return normal.reduce((sum, value, axis) => sum + value * (a![axis]! - middle[axis]!), 0) > 0
  })
}

test("a falling block stands in the middle of its place", () => {
  const drawn = new Entities(looks)
  expect(reach(drawn.put([entity({ type: "falling_block", block: "sand" })]))).toEqual([[1.5, 5, -3.5], [2.5, 6, -2.5]])
  expect(drawn.labels).toEqual([])
})

test("what has no shape is a box of its size with its name", () => {
  const drawn = new Entities(looks)
  expect(reach(drawn.put([entity({ name: "cow#2" })]))).toEqual([[1.55, 5, -3.45], [2.45, 6.4, -2.55]])
  expect(drawn.labels.map(({ text }) => text)).toEqual(["cow#2"])
  expect(reach(drawn.put([entity({ baby: true })]))[1][1]).toBe(5.7)
})

test("an item has its picture and its count, or a box with its own name", () => {
  const drawn = new Entities(looks)
  const item = (item: string, count: number, name = "item") => entity({ type: "item", name, items: { item: { item, count } } })
  const quads = (count: number) => drawn.put([item("stick", count)]).length / QUAD_WORDS / 6
  expect([1, 2, 17, 33, 64].map(quads)).toEqual([1, 2, 3, 4, 5])
  expect(drawn.labels.map(({ text }) => text)).toEqual(["64"])
  drawn.put([item("unknown[damage=3]", 1, "item#5")])
  expect(drawn.labels.map(({ text }) => text)).toEqual(["unknown"])
})

test("the same moment always gives the same picture", () => {
  const picture = () => [...new Entities(looks).put([entity({ type: "item", age: 41.35, items: { item: { item: "stick", count: 5 } } })])]
  expect(picture()).toEqual(picture())
})

const part = (more: Partial<ModelPart>): ModelPart => ({ pose: [0, 0, 0, 0, 0, 0, 1, 1, 1], visible: true, cubes: [], children: {}, ...more })
/** Corners in pixels, with the sides of a cube as the game's models have them. */
const cube = (from: Rgb, to: Rgb): ModelPart["cubes"][number] => {
  const faces = boxFaces([{ from, to, color: [1, 1, 1] }], TILE, {})
  return { sides: Array.from({ length: 6 }, (_, side) => ({ corners: [0, 1, 2, 3].map((corner) => {
    const [x, y, z] = faces.subarray((side * 4 + corner) * 13)
    return { x: x!, y: y!, z: z!, u: NaN, v: 0.5 }
  }) })) }
}

const PLAIN = -1
/** As the game's renderers begin: turned to where the body looks, upright, and with the middle 1.501 above the feet. */
function upright(body: number): mat4 {
  const matrix = mat4.fromYRotation(mat4.create(), ((180 - body) * Math.PI) / 180)
  mat4.scale(matrix, matrix, [-1, -1, 1])
  return mat4.translate(matrix, matrix, [0, -1.501, 0])
}

test("a mob stands upright on its place and looks where its body points", () => {
  // In the game's models y points down, 24 is the ground and the head is at the north side.
  const root = part({ children: {
    body: part({ pose: [0, 12, 0, 0, 0, 0, 1, 1, 1], cubes: [cube([-2, -4, -2], [2, 12, 2])] }),
    head: part({ cubes: [cube([-2, 0, -12], [2, 4, -8])] }),
    hidden: part({ visible: false, children: { inner: part({ cubes: [cube([-99, -99, -99], [99, 99, 99])] }) } }),
  } })
  const modelOf = ({ body }: { body: number }) => [{ texture: "entity/test", root, matrix: upright(body), tint: PLAIN }]
  const drawn = new Entities(Object.assign(Object.create(looks), { mobs: { modelOf, textures: { region: () => TILE } } }))
  const [min, max] = reach(drawn.put([entity({ pos: [0, 0, 0] })]))
  expect([min[1], max[1], max[2]]).toEqual([0.001, 1.501, 0.75])
  expect(reach(drawn.put([entity({ pos: [0, 0, 0], body: 90 })]))[0][0]).toBe(-0.75)
  expect(drawn.labels).toEqual([])
})

test("a mob is a box with its name until its own texture is there, and never nothing", () => {
  const there = new Set<string>()
  const layer = (texture: string) => ({ texture, root: part({ cubes: [cube([-2, 0, -2], [2, 24, 2])] }), matrix: upright(0), tint: PLAIN })
  const mobs = { modelOf: () => [layer("skin"), layer("clothes")], textures: { region: (name: string) => (there.has(name) ? TILE : undefined) } }
  const drawn = new Entities(Object.assign(Object.create(looks), { mobs }))
  const show = () => [drawn.put([entity({ name: "cow#2" })]).length > 0, drawn.labels.map(({ text }) => text)]
  expect(show()).toEqual([true, ["cow#2"]])
  there.add("clothes")
  expect(show()).toEqual([true, ["cow#2"]])
  there.add("skin")
  expect(show()).toEqual([true, []])
})

test("only what was just hurt or dies is red", () => {
  const isRed = (told: Partial<Entity>) => new Entities(looks).put([entity(told)])[6]! >>> 30 === 3
  expect([{}, { sinceHurt: 9.9 }, { sinceHurt: 10 }, { sinceHurt: 30, sinceDeath: 30 }].map(isRed)).toEqual([false, true, false, true])
})

test("sides face outwards, however a part is turned or mirrored", () => {
  const collected = new Collected()
  const shape = shapeOf(boxFaces([{ from: [-1, -1, -1], to: [1, 1, 1], color: [1, 1, 1] }], TILE, {}))
  for (const scale of [[1, 1, 1], [-1, 1, 1], [1, -2, -1]] as const) {
    const matrix = mat4.fromTranslation(mat4.create(), [3, 0, 0])
    mat4.rotateY(matrix, matrix, 0.7)
    collected.clear()
    collected.shape(shape, mat4.scale(matrix, matrix, [...scale]), [1, 1, 1])
    expect(looksOutside(collected.all(), [3, 0, 0])).toBe(true)
  }
})

test("a layer takes its part of its own texture, and is left out until that is there", () => {
  const cubes = [cube([0, 0, 0], [1, 1, 1])]
  cubes[0]!.sides.forEach(({ corners }) => corners.forEach((corner, index) => Object.assign(corner, { u: index % 2, v: index > 1 ? 1 : 0 })))
  const regions: Record<string, [number, number, number, number]> = { cow: [0.5, 0, 0.75, 0.5], calf: [0.25, 0, 0.5, 0.5] }
  const shapes = new ModelShapes({ region: (name) => regions[name] })
  const collected = new Collected()
  const put = (texture: string) => {
    collected.clear()
    shapes.put({ texture, root: part({ cubes }), matrix: mat4.create(), tint: 0xffff0000 | 0 }, [0, 0, 0], false, collected)
    return new Set(Array.from({ length: collected.all().length / WORDS }, (_, corner) => Number(((collected.all()[corner * WORDS + 3]! & 0xffff) / 65_536).toFixed(2))))
  }
  expect(put("wolf")).toEqual(new Set())
  expect(put("cow")).toEqual(new Set([0.5, 0.75]))
  expect(put("calf")).toEqual(new Set([0.25, 0.5]))
  const color = collected.all()[WORDS - 1]!
  expect([color & 0x3ff, (color >>> 10) & 0x3ff, (color >>> 20) & 0x3ff].map((value) => value > 0)).toEqual([true, false, false])
})
