import { test, type Context, type InnerEntity, type Player } from "mpt"

/** It thinks but cannot walk, so nothing random moves it. */
const CANNOT_WALK = '{attributes:[{id:"minecraft:movement_speed",base:0.0}]}'

/** In water a mob decides at random in each tick whether it swims up. */
const FLOATS = "42"

/** What can be compared without a seed: where a cow looks and when it moos is random. */
const about = (player: Player, cow: string) => [
  ...player.saw("entity").flatMap(({ yaw, pitch, head, ...probe }: any) =>
    probe.entity !== cow || (probe.change === "move" && !probe.pos && probe.ground === undefined) ? [] : [probe]),
  ...player.saw("sound").flatMap(({ tick, sound }) => (sound.includes("ambient") ? [] : [{ tick, sound }])),
]

test("cow: a calf from a cold biome appears", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  const cow = await scene.spawn("cow", "2.5 1 0.5", '{NoAI:1b,Age:-6000,variant:"cold",Rotation:[90f,0f]}')
  await step(1)
  check("the calf", player.entity(cow))
})

for (const height of [1, 3, 4, 10]) {
  test(`cow: falls and lands (${height} ${height === 1 ? "block" : "blocks"})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await player.moveTo("-0.5 5 -0.5")
    const cow = await scene.spawn("cow", `2.5 ${1 + height} 2.5`, CANNOT_WALK)
    await step(40)
    check("the fall", about(player, cow))
  })
}

for (const [name, block] of [
  ["slab", "stone_slab[type=bottom]"], ["fence", "oak_fence"], ["hay", "hay_block"], ["honey", "honey_block"],
  ["slime", "slime_block"], ["bed", "red_bed[part=foot,facing=south]"], ["water", "water"], ["cobweb", "cobweb"],
] as const) {
  test(`cow: falls six blocks onto something else (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place({ "2 1 2": block })
    await player.moveTo("-0.5 5 -0.5")
    const cow = await scene.spawn("cow", "2.5 7 2.5", CANNOT_WALK, name === "water" ? { seed: FLOATS } : {})
    await step(60)
    check("the fall", about(player, cow))
  })
}

for (const [side, place] of [["west", "0.5 1 2.5"], ["north", "2.5 1 0.5"], ["north-west", "1 1 1"]] as const) {
  test(`cow: is hit and flies back (from the ${side})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 15 })
    await player.moveTo(place)
    const cow = await scene.spawn("cow", "2.5 1 2.5", CANNOT_WALK)
    await step(11)
    await player.attack(cow)
    await step(25)
    check("the hit", about(player, cow))
  })
}

for (const pause of [5, 12]) {
  test(`cow: is hit twice (${pause} ticks apart)`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 19 })
    await player.moveTo("0.5 1 2.5")
    const cow = await scene.spawn("cow", "2.5 1 2.5", CANNOT_WALK)
    await step(11)
    await player.attack(cow)
    await step(pause)
    await player.attack(cow)
    await step(25)
    check("the hits", about(player, cow))
  })
}

test("cow: is hit by a sprinting player", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 19 })
  await player.moveTo("0.5 1 2.5", { yaw: -90, pitch: 0 })
  const cow = await scene.spawn("cow", "2.5 1 2.5", CANNOT_WALK)
  await step(10)
  await player.act({ kind: "sprint", on: true })
  await step(1)
  await player.attack(cow)
  await step(30)
  check("the hit", about(player, cow))
})

test("cow: dies from a hit", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 15 })
  await player.moveTo("0.5 1 2.5")
  const cow = await scene.spawn("cow", "2.5 1 2.5", CANNOT_WALK.replace("{", "{Health:1f,"))
  await step(11)
  await player.attack(cow)
  await step(30)
  check("the death", about(player, cow))
})

test("cow: dies from a fall of 20 blocks", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.moveTo("-0.5 5 -0.5")
  const cow = await scene.spawn("cow", "2.5 21 2.5", CANNOT_WALK)
  await step(60)
  check("the death", about(player, cow))
})

const WAYS: Record<string, { from?: string; blocks?: [string, string][]; ticks?: number; seed?: string }> = {
  "over flat ground": {},
  "not along an axis": { from: "6.2 1 4.8" },
  "around a wall": { blocks: [["stone", "4 1..2 -4..2"]], ticks: 150 },
  "past a pillar": { blocks: [["stone", "4 1..2 0"]] },
  "through a gap": { blocks: [["stone", "4 1..2 -9..-1"], ["stone", "4 1..2 1..9"]] },
  "up a step and down": { blocks: [["stone", "3..5 1 -9..9"]] },
  "over slabs": { blocks: [["stone_slab[type=bottom]", "3..5 1 -9..9"]] },
  "through a gate": { blocks: [["oak_fence", "4 1 -9..-1"], ["oak_fence_gate[facing=east,open=true]", "4 1 0"], ["oak_fence", "4 1 1..9"]] },
  "through water": { blocks: [["stone", "4..5 -1 -9..9"], ["water", "4..5 0 -9..9"]], ticks: 150, seed: FLOATS },
}

/** `4 1..2 0` is two blocks. */
function filled(state: string, area: string): Record<string, string> {
  const [xs, ys, zs] = area.split(" ").map((range) => {
    const [from, to = from] = range.split("..").map(Number) as [number, number?]
    return Array.from({ length: to! - from + 1 }, (_, index) => from + index)
  }) as [number[], number[], number[]]
  return Object.fromEntries(xs.flatMap((x) => ys.flatMap((y) => zs.map((z) => [`${x} ${y} ${z}`, state]))))
}

for (const [name, { from = "8.5 1 0.5", blocks = [], ticks = 110, seed }] of Object.entries(WAYS)) {
  test(`cow: follows wheat (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 19 })
    for (const [state, area] of blocks) await scene.place(filled(state, area))
    await player.moveTo("-0.5 1 -0.5")
    await player.hold("wheat")
    const cow = await scene.spawn("cow", from, "{}", { seed })
    await step(ticks)
    check("the way", player.saw("entity").filter((probe) => probe.entity === cow))
  })
}

/** With a seed every tick can be compared. The first other `random` tells which decision was different. */
async function everyTick({ server, step, check }: Context, ticks: number): Promise<void> {
  for (let done = 0; done < ticks; done++) {
    await step(1)
    const [cow] = await server.entities("cow")
    check("the cow", cow && inside(cow))
  }
}
const inside = ({ pos, yaw, head, goals, random }: InnerEntity) => ({ pos, yaw, head, goals, random })

const meadow = async ({ scene }: Context) => {
  await scene.floor("dirt", { size: 25, y: -1 })
  await scene.floor("grass_block", { size: 25 })
}

test("cow: looks at the player and around", async (context) => {
  await meadow(context)
  await context.player.moveTo("3.5 1 0.5")
  await context.scene.spawn("cow", "-0.5 1 0.5", CANNOT_WALK, { seed: "2" })
  await everyTick(context, 160)
})

test("cow: strolls over a meadow", async (context) => {
  await meadow(context)
  await context.player.moveTo("-0.5 11 -0.5")
  await context.scene.spawn("cow", "-0.5 1 -0.5", "{}", { seed: "1" })
  await everyTick(context, 200)
})

test("cow: panics after a hit", async (context) => {
  await meadow(context)
  await context.player.moveTo("-2.5 1 -0.5")
  await context.scene.spawn("cow", "-0.5 1 -0.5", "{}", { seed: "1" })
  await everyTick(context, 11)
  await context.player.attack("cow")
  await everyTick(context, 80)
})

test("cow: is too slow for its long way", async (context) => {
  const { scene, player, server, step, check } = context
  await meadow(context)
  await player.moveTo("-0.5 11 -0.5")
  await scene.spawn("cow", "-0.5 1 -0.5", CANNOT_WALK.replace("0.0", "0.05"), { seed: "5" })
  for (let part = 0; part < 24; part++) {
    await step(100)
    const [cow] = await server.entities("cow")
    check("the cow", cow && { ...inside(cow), path: cow.path })
  }
})

test("cow: walks against open trapdoors", async (context) => {
  await meadow(context)
  const ring = [["east", "3 1 -5..3"], ["west", "-5 1 -5..3"], ["south", "-4..2 1 3"], ["north", "-4..2 1 -5"]] as const
  for (const [facing, area] of ring) await context.scene.place(filled(`oak_trapdoor[open=true,facing=${facing}]`, area))
  await context.player.moveTo("-0.5 11 -0.5")
  await context.scene.spawn("cow", "-0.5 1 -0.5", "{}", { seed: "2" })
  await context.step(240)
  await everyTick(context, 150)
})

for (const [name, block, at, data] of [
  ["a cow over the edge of a hole", "air", "2.2 1 2.2", "{}"], ["a calf beside a fence post", "oak_fence", "2.5 1 2.9", "{Age:-24000}"],
] as const) {
  test(`cow: starts where nobody can stand (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 19, y: -4 })
    await scene.floor("stone", { size: 19 })
    await scene.place(block === "air" ? { "2 0 2": "air" } : { "2 1 2": block })
    await player.moveTo(block === "air" ? "5.5 1 5.5" : "2.5 1 -4.5")
    await player.hold("wheat")
    const cow = await scene.spawn("cow", at, data, { seed: "1" })
    await step(70)
    check("the way", player.saw("entity").filter((probe) => probe.entity === cow))
  })
}

test("cow: does not find out of a large fire", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 19 })
  await scene.place({ ...filled("soul_soil", "1..3 0 1..3"), ...filled("soul_fire", "1..3 1 1..3") })
  await player.moveTo("-4.5 1 2.5")
  const cow = await scene.spawn("cow", "2.5 1 2.5", "{}", { seed: "1" })
  await step(75)
  check("the cow", about(player, cow))
})

test("cow: walks off a field of magma blocks", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 19 })
  await scene.place(filled("magma_block", "0..4 0 0..4"))
  await player.moveTo("-4.5 1 2.5")
  await player.hold("wheat")
  const cow = await scene.spawn("cow", "2.5 1 2.5", '{active_effects:[{id:"minecraft:fire_resistance",duration:-1}]}', { seed: "1" })
  await step(60)
  check("the way", about(player, cow))
})

/** With this seed a cow looks at a player at once, if it sees one. */
const LOOKS = "38"

for (const [name, block, cow, player] of [
  ["diagonal, a block beside it in x", "3 2 2", "2.5 1 2.5", "5.5 1 5.5"], ["diagonal, a block beside it in z", "2 2 3", "2.5 1 2.5", "5.5 1 5.5"],
  ["along an edge, a block in the west", "2 2 3", "3 1 2.5", "3 1 5.5"], ["along an edge, a block in the east", "3 2 3", "3 1 2.5", "3 1 5.5"],
] as const) {
  test(`cow: sees a player past a block (${name})`, async ({ scene, player: tester, step, check }) => {
    await scene.floor("stone", { size: 15 })
    await scene.place({ [block]: "stone" })
    await tester.moveTo(player)
    const name = await scene.spawn("cow", cow, CANNOT_WALK, { seed: LOOKS })
    await step(10)
    check("the head", tester.saw("entity").filter((probe) => probe.entity === name))
  })
}
