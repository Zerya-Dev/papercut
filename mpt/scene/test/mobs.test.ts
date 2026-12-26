import { expect, test } from "vitest"
import { Machine } from "../src/machine/machine.ts"
import { Mobs, type Seen } from "../src/mobs.ts"
import { providersOf } from "../src/renderers.ts"
import type { Part } from "../src/shapes.ts"
import { GAME, openJar, WITHOUT_GAME } from "./game.ts"

const COW: Seen = {
  type: "cow", yaw: 0, pitch: 0, head: 0, body: 0, walk: { position: 0, speed: 0 }, pose: "standing", flags: [],
  baby: false, variant: undefined, age: 20, sinceHurt: undefined, sinceDeath: undefined,
}
const cubesIn = ({ cubes, children }: Part): unknown[] => [cubes, ...Object.values(children).flatMap(cubesIn)]

test.skipIf(!GAME)(`entities get the models and textures of their kind${GAME ? "" : ` (${WITHOUT_GAME})`}`, async () => {
  const jar = await openJar()
  const mobs = new Mobs(jar)
  const texturesOf = (seen: Partial<Seen>) => mobs.modelOf({ ...COW, ...seen })?.map(({ texture }) => texture)

  expect(texturesOf({})).toEqual(["entity/cow/cow_temperate"])
  expect(texturesOf({ variant: "minecraft:cold" })).toEqual(["entity/cow/cow_cold"])
  expect(texturesOf({ baby: true, variant: "warm" })).toEqual(["entity/cow/cow_warm_baby"])
  expect(texturesOf({ type: "cat", variant: "all_black" })).toEqual(["entity/cat/cat_all_black"])
  expect(texturesOf({ type: "mooshroom", variant: "brown" })).toEqual(["entity/cow/mooshroom_brown"])
  expect(texturesOf({ type: "spider" })?.length).toBe(2)
  expect(texturesOf({ type: "player" })).toEqual(["entity/player/slim/steve"])
  expect(mobs.modelOf({ ...COW, type: "sheep", variant: "red" })!.map(({ texture, tint }) => [texture, tint !== -1])).toEqual([
    ["entity/sheep/sheep", false], ["entity/sheep/sheep_wool_undercoat", true], ["entity/sheep/sheep_wool", true],
  ])
  expect(texturesOf({ type: "sheep", variant: "red", sheared: true })).toEqual(["entity/sheep/sheep", "entity/sheep/sheep_wool_undercoat"])
  expect(texturesOf({ type: "horse", variant: "chestnut", markings: "white_dots" })).toEqual(["entity/horse/horse_chestnut", "entity/horse/horse_markings_whitedots"])
  expect(texturesOf({ type: "villager", variant: "minecraft:desert", profession: "minecraft:librarian", level: 3 })).toEqual([
    "entity/villager/villager", "entity/villager/type/desert", "entity/villager/profession/librarian", "entity/villager/profession_level/gold",
  ])
  expect(texturesOf({ type: "item" })).toBe(undefined)
  const [hatless, hatted] = ["cleric", "librarian"].map((profession) => mobs.modelOf({ ...COW, type: "villager", variant: "desert", profession })![1]!)
  expect(cubesIn(hatted!.root).flat().length).toBeLessThan(cubesIn(hatless!.root).flat().length)

  const matrixOf = (seen: Partial<Seen>) => mobs.modelOf({ ...COW, ...seen })![0]!.matrix
  expect(matrixOf({ type: "slime", size: 4 })[5]).toBeCloseTo(4 * matrixOf({ type: "slime" })[5]!, 5)
  const [sitting, upright] = [true, false].map((sitting) => mobs.modelOf({ ...COW, type: "wolf", sitting })![0]!.root)
  expect(sitting).not.toEqual(upright)

  const [walking] = mobs.modelOf({ ...COW, walk: { position: 3, speed: 1 } })!
  const [again] = mobs.modelOf({ ...COW, walk: { position: 3, speed: 1 } })!
  const [standing] = mobs.modelOf(COW)!
  expect(again).toEqual(walking)
  expect(standing!.root).not.toEqual(walking!.root)
  expect(cubesIn(standing!.root).every((cubes, index) => cubes === cubesIn(walking!.root)[index])).toBe(true)

  const missing = [...providersOf(new Machine(jar)).keys()].flatMap((type) => (texturesOf({ type }) ?? []).filter((texture) => !jar.places.has(`assets/minecraft/textures/${texture}.png`)).map((texture) => `${type}: ${texture}`))
  expect(missing).toEqual([])
})
