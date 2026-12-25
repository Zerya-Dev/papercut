import { expect, test } from "vitest"
import type { Event, Pos } from "../../src/protocol.ts"
import { differences, differencesAt, keyOf, timeline, type Timeline, worldAt } from "../src/model/world.ts"
import { Blocks, Mesher, nameOf, SECTION } from "../src/scene/blocks.ts"
import type { Faces } from "../src/scene/faces.ts"
import { type Look, type Looks } from "../src/scene/looks.ts"

const STATES = ["air", "stone", "glass", "lever[powered=false]", "lever[powered=true]"]
const EDGE = 20

/** The same numbers in every run. */
function numbers(seed: number) {
  let state = seed
  return (below: number) => (state = (state * 48_271) % 2_147_483_647) % below
}

function scene(seed: number): Timeline {
  const next = numbers(seed)
  const pos = (): Pos => [next(EDGE * 2) - EDGE, next(EDGE), next(EDGE * 2) - EDGE]
  const start = Array.from({ length: 4000 }, () => ({ pos: pos(), state: STATES[1 + next(4)]! }))
  const events = Array.from({ length: 300 }, (_, index): Event => ({ tick: 1 + Math.floor(index / 10), kind: "block", pos: pos(), state: STATES[next(5)]! }))
  return timeline(start, events)
}

function shown({ states, sections }: Blocks): Map<string, string> {
  const world = new Map<string, string>()
  for (const { pos: [sx, sy, sz], ids } of sections.values()) {
    ids.forEach((id, index) => {
      const at: Pos = [sx * SECTION + (index % SECTION), sy * SECTION + Math.floor(index / SECTION ** 2), sz * SECTION + (Math.floor(index / SECTION) % SECTION)]
      if (id !== 0) world.set(keyOf(at), states[id]!)
    })
  }
  return world
}

const inOrder = (world: ReadonlyMap<string, string>) => [...world].sort()

test("shows the blocks of any tick, whatever it showed before", () => {
  const [first, second] = [scene(1), scene(2)]
  const blocks = new Blocks()
  for (const [run, tick] of [[first, 0], [first, 1], [first, 2], [first, 30], [first, 7], [first, 7], [second, 9], [first, 0]] as const) {
    blocks.show(run, tick)
    expect(inOrder(shown(blocks))).toEqual(inOrder(worldAt(run, tick)))
  }
})

test("a tick touches only the sections in which something changed, and those that border on it", () => {
  const start = Array.from({ length: 100 }, (_, x) => ({ pos: [x, 0, 0] as Pos, state: "stone" }))
  const run = timeline(start, [{ tick: 3, kind: "block", pos: [40, 0, 0], state: "glass" }, { tick: 4, kind: "block", pos: [48, 0, 0], state: "glass" }])
  const blocks = new Blocks()
  const touched = () => [...blocks.takeChanged()].map((name) => blocks.sections.get(name)!.pos[0])
  blocks.show(run, 0)
  expect(touched()).toHaveLength(7)
  blocks.show(run, 2)
  expect(touched()).toEqual([])
  blocks.show(run, 3)
  expect(touched()).toEqual([2])
  blocks.show(run, 4)
  expect(touched()).toEqual([3, 2])
})

test("no two sections of the largest world have the same name", () => {
  const [far, high] = [1_875_000, 127]
  const names = [-far, -far + 1, -1, 0, 1, far].flatMap((x) => [-high, -1, 0, high].flatMap((y) => [-far, -1, 0, far - 1, far].map((z) => nameOf(x, y, z))))
  expect(new Set(names).size).toBe(6 * 4 * 5)
  expect(names.every(Number.isSafeInteger)).toBe(true)
})

test("neighbours hide each other's sides, also across the border of a section", () => {
  const asked = new Map<string, number>()
  const looks = {
    of: (state: string) => ({
      isFull: state === "stone", joins: state === "glass" ? "glass" : undefined,
      faces: (hidden: number) => ({ solid: Float32Array.of(hidden), seeThrough: new Float32Array() }),
    }) as Partial<Look> as Look,
  } as Partial<Looks> as Looks
  const run = scene(3)
  const world = worldAt(run, 12)
  const blocks = new Blocks()
  blocks.show(run, 12)
  const mesher = new Mesher(looks)
  for (const section of blocks.sections.values()) {
    for (const { faces, x, y, z } of mesher.facesOf(blocks, section).solid) asked.set(keyOf([x, y, z]), (faces as Faces)[0]!)
  }
  const hides = (neighbour: string | undefined, state: string) => neighbour === "stone" || (neighbour === "glass" && state === "glass")
  const expected = [...world].map(([key, state]) => {
    const [x, y, z] = key.split(" ").map(Number) as Pos
    const around = [[x, y + 1, z], [x, y - 1, z], [x, y, z - 1], [x, y, z + 1], [x - 1, y, z], [x + 1, y, z]] as Pos[]
    return [key, around.reduce((mask, pos, side) => mask | (Number(hides(world.get(keyOf(pos)), state)) << side), 0)] as const
  })
  expect(asked).toEqual(new Map(expected))
})

test("finds what two runs do not have in common in a tick", () => {
  const start = Array.from({ length: 50 }, (_, x) => ({ pos: [x, 0, 0] as Pos, state: "stone" }))
  const next = numbers(5)
  const events = Array.from({ length: 60 }, (_, index): Event => ({ tick: 1 + Math.floor(index / 4), kind: "block", pos: [next(50), 0, 0], state: STATES[next(5)]! }))
  const [one, other] = [timeline(start, events), timeline(start, events.filter((_, index) => index % 7 !== 0))]
  for (let tick = 0; tick <= 16; tick++) expect(differencesAt(one, other, tick)).toEqual(differences(worldAt(one, tick), worldAt(other, tick)))
})
