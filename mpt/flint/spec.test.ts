import { expect, test } from "vitest"
import { entityProblem, plainNbt, stateOf } from "./match.ts"
import { blockText, type EntityCheck, itemText, parseSpec, snbt } from "./spec.ts"

const spec = (timeline: unknown[], setup = {}) => parseSpec(JSON.stringify({ setup: { cleanup: { region: [[0, 0, 0], [1, 1, 1]] }, ...setup }, timeline }))

test("every spelling of a block gives the same state", () => {
  const { timeline } = spec([
    { at: 0, do: "place", pos: [0, 0, 0], block: { id: "minecraft:repeater", delay: 2, powered: false } },
    { at: 0, do: "place", pos: [0, 0, 0], block: { id: "repeater", properties: { powered: "false", delay: "2" } } },
  ])
  const blocks = timeline.get(0)!.flatMap((entry) => (entry.do === "place" ? entry.blocks : []))
  expect(blocks.map(({ block }) => stateOf(block))).toEqual(["repeater[delay=2,powered=false]", "repeater[delay=2,powered=false]"])
})

test("an entry with several ticks happens in each of them", () => {
  const { timeline, lastTick } = spec([{ at: [2, 5], do: "interact" }, { at: 5, do: "remove", pos: [0, 0, 0] }])
  expect([...timeline].map(([tick, entries]) => [tick, entries.map((entry) => entry.do)])).toEqual([[2, ["interact"]], [5, ["interact", "place"]]])
  expect(lastTick).toBe(5)
})

test("a check is about a block, a slot, the time or an entity", () => {
  const checks = [
    { pos: [0, 0, 0], is: { id: "stone" } },
    { slot: "hotbar1", is: "empty" },
    { time: 6000 },
    { is: "minecraft:item", pos: [0.5, 0, 0.5], position_tolerance: 1, "Item.id": "minecraft:stone" },
  ]
  const [entry] = spec([{ at: 0, do: "assert", checks }]).timeline.get(0)!
  expect(entry).toMatchObject({
    checks: [
      { kind: "block" },
      { kind: "slot", slot: "hotbar1" },
      { kind: "time", time: 6000 },
      { kind: "entity", type: "minecraft:item", exists: true, distance: 1, nbt: { "Item.id": "minecraft:stone" } },
    ],
  })
})

test("a test that names game rules gets vanilla's value for the ones it leaves out", () => {
  expect(spec([]).world.rules["minecraft:advance_time"]).toBe("false")
  const { rules } = spec([], { world: { gamerules: { "minecraft:spawn_mobs": false } } }).world
  expect(rules).toEqual({ "minecraft:spawn_mobs": "false", "minecraft:advance_time": "true", "minecraft:advance_weather": "true" })
})

test("data is written as Minecraft's commands read it", () => {
  expect(snbt({ Items: '[{Slot: 0b, id: "minecraft:stone"}]', Cooldown: 0, Name: "a b", NoAI: "1b", id: "10" })).toBe(
    '{Items:[{Slot: 0b, id: "minecraft:stone"}],Cooldown:0,Name:"a b",NoAI:1b,id:"10"}',
  )
  expect(blockText({ id: "minecraft:chest", properties: { facing: "west" }, nbt: { Items: "[]" } })).toBe("minecraft:chest[facing=west]{Items:[]}")
  expect(itemText({ id: "stick", count: 2, components: { "minecraft:damage": "3" } })).toBe("stick[minecraft:damage=3]")
})

test("data is compared without quotes, spaces and the two ways to write a boolean", () => {
  expect(plainNbt("true")).toBe("1b")
  expect(plainNbt('"minecraft:stone"')).toBe("minecraft:stone")
  expect(plainNbt("[I; 1, 2]")).toBe("[I;1,2]")
  expect(plainNbt('{a: "b c"}')).toBe('{a:"b c"}')
  expect(plainNbt("0.5f")).not.toBe(plainNbt("0.5"))
})

test("entities are compared by number, place, look and data", () => {
  const check: EntityCheck = { kind: "entity", type: "wolf", exists: true, distance: 0.25, angle: 2, nbt: {} }
  const wolf = { pos: [0, 64, 0], look: [-179, 0], nbt: { Sitting: "0b" } }
  expect(entityProblem(check, [])).toMatchObject({ actual: "none" })
  expect(entityProblem({ ...check, exists: false }, [wolf])).toMatchObject({ expected: "none" })
  expect(entityProblem({ ...check, count: 1 }, [wolf, wolf])).toEqual({ expected: "1", actual: "2" })
  expect(entityProblem({ ...check, pos: [0, 64.2, 0], look: { yaw: 179, pitch: 0 }, nbt: { Sitting: false } }, [wolf])).toBeUndefined()
  expect(entityProblem({ ...check, pos: [0, 65, 0] }, [wolf])).toMatchObject({ actual: "at 0 64 0" })
  expect(entityProblem({ ...check, nbt: { Owner: "1b" } }, [wolf])).toMatchObject({ actual: "no Owner" })
})
