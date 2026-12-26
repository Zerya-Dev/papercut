import { test, type Player } from "mpt"
import { sounds } from "./data/condition.ts"

const kind = (state: string) => state.replace(/age=\d+,?/, "")

for (const [name, blocks] of [
  ["on stone", { "2 0 0": "stone" }], ["on planks", { "2 0 0": "oak_planks" }], ["on soul sand", { "2 0 0": "soul_sand" }], ["on soul soil", { "2 0 0": "soul_soil" }],
  ["on a bottom slab", { "2 0 0": "oak_slab[type=bottom]" }], ["on a top slab", { "2 0 0": "stone_slab[type=top]" }], ["on glass", { "2 0 0": "glass" }],
  ["on leaves", { "2 0 0": "oak_leaves[persistent=true]" }], ["in the air", {}],
  ["beside planks", { "3 1 0": "oak_planks" }], ["between planks", { "3 1 0": "oak_planks", "1 1 0": "oak_planks", "2 1 1": "oak_planks", "2 1 -1": "oak_planks" }],
  ["under planks", { "2 2 0": "oak_planks" }], ["beside stone", { "3 1 0": "stone" }], ["beside a waterlogged fence", { "3 1 0": "oak_fence[waterlogged=true]" }],
] as const) {
  test(`fire: where it can stand and its sides (${name})`, async ({ scene, player, step, check }) => {
    await scene.place(blocks)
    await player.command("setblock 3 65 1 fire")
    await step(1)
    check("the fire", kind(player.block("2 1 0")))
  })
}

for (const [name, first, change] of [
  ["the ground goes", { "2 0 0": "stone" }, "3 64 1 air"], ["planks beside it go", { "2 0 0": "air", "3 1 0": "oak_planks", "1 1 0": "oak_planks" }, "4 65 1 air"],
  ["planks come", { "2 0 0": "air", "3 1 0": "oak_planks" }, "2 65 1 oak_planks"], ["soul sand goes", { "2 0 0": "soul_sand" }, "3 64 1 stone"],
] as const) {
  test(`fire: a neighbour changes (${name})`, async ({ scene, player, step, check }) => {
    await scene.place(first)
    await player.command(`setblock 3 65 1 ${name.includes("soul") ? "soul_fire" : "fire"}`)
    await step(1)
    await player.command(`setblock ${change}`)
    await step(2)
    check("the fire", kind(player.block("2 1 0")))
  })
}

const itemsOf = (player: Player) => {
  const seen = new Map<string, string>()
  for (const probe of player.saw("entity")) if (probe.change === "equip" && probe.slot === "item" && probe.item && !seen.has(probe.entity)) seen.set(probe.entity, `${probe.count ?? 1} ${probe.item}`)
  return [...seen.values()].sort()
}

const goes = (player: Player, pos: string) => player.block(pos) === "air"

for (const [name, spread, grounds] of [
  ["nothing puts it out here", 128, { netherrack: "fire", magma_block: "fire", soul_sand: "soul_fire" }], ["rule 0", 0, { stone: "fire" }],
] as const) {
  test(`fire: never goes out (${name})`, { timeout: 120_000 }, async ({ scene, player, step, check }) => {
    const places = Object.entries(grounds).flatMap(([ground, fire], row) => [-6, -3, 0, 3, 6].map((x) => ({ ground, fire, x, z: 3 * row })))
    await scene.place(Object.fromEntries(places.map(({ ground, x, z }) => [`${x} 0 ${z}`, ground])))
    await player.command(`gamerule fire_spread_radius_around_player ${spread}`)
    for (const { fire, x, z } of places) await player.command(`setblock ${x + 1} 65 ${z + 1} ${fire}`)
    await step(600)
    for (const ground of Object.keys(grounds)) check(ground, places.filter((place) => place.ground === ground && !goes(player, `${place.x} 1 ${place.z}`)).length)
  })
}

// Far from each other, because fire jumps. One scene has them all, because most of the time is waiting.
const BESIDE = { oak_planks: "-6 1 -6", "oak_leaves[persistent=true]": "0 1 -6", white_wool: "6 1 -6", oak_log: "-6 1 6", stone: "0 1 6", crimson_planks: "6 1 6" }
const near = (pos: string, x: number, y: number) => pos.split(" ").map((n, axis) => Number(n) + ([x, y, 0][axis] ?? 0)).join(" ")

test("fire: ticks until it goes out, and until a block beside it burns away", { repeat: 20, timeout: 120_000 }, async ({ scene, player, step, check }) => {
  const lonely = "0 1 0"
  await scene.place({ [near(lonely, 0, -1)]: "stone" })
  for (const [block, pos] of Object.entries(BESIDE)) await scene.place({ [near(pos, 0, -1)]: "netherrack", [near(pos, 1, 0)]: block })
  for (const pos of [lonely, ...Object.values(BESIDE)]) {
    const [x, , z] = pos.split(" ").map(Number) as [number, number, number]
    await player.command(`setblock ${x + 1} 65 ${z + 1} fire`)
  }
  const last: Record<string, number> = {}
  for (let ticks = 0; ticks < 600; ticks += 20) {
    if (!goes(player, lonely)) last["on stone"] = ticks
    for (const [block, pos] of Object.entries(BESIDE)) if (player.block(near(pos, 1, 0)).startsWith(block.split("[")[0]!)) last[block] = ticks
    await step(20)
  }
  for (const name of ["on stone", ...Object.keys(BESIDE)]) check(name, last[name] ?? 0)
})

// Every kind of block that holds stacks, each with an item of its own. A Blood test counts those that burn.
const WOODS = ["oak", "spruce", "birch", "jungle", "acacia", "cherry", "dark_oak", "pale_oak", "poplar", "mangrove", "bamboo", "crimson", "warped"]
const slot = (id: string) => `{Items:[{Slot:0b,id:${id},count:5}]}`
const STORES: [string, string][] = [
  ...WOODS.map((wood): [string, string] => [`${wood}_shelf`, slot(`${wood}_button`)]),
  ["lectern[has_book=true]", "{Book:{id:writable_book}}"], ["chiseled_bookshelf[slot_0_occupied=true]", slot("book")], ["chest", slot("stick")], ["barrel", slot("bowl")],
  ["crafter", slot("brick")], ["dispenser", slot("clay_ball")], ["furnace", slot("flint")], ["jukebox[has_record=true]", "{RecordItem:{id:music_disc_cat}}"],
  ["decorated_pot", "{item:{id:feather,count:5}}"], ["red_shulker_box", slot("leather")], ["suspicious_sand", "{item:{id:emerald}}"],
]

test("fire: what lies in a block that it eats", { timeout: 120_000 }, async ({ scene, player, step, check }) => {
  await scene.floor("netherrack", { size: 21 })
  await player.moveTo("0.5 6 0.5")
  await player.moveTo("0.5 12 0.5")
  const places = STORES.map(([state, data], i) => ({ state, data, x: 4 * (i % 5) - 8, z: 4 * Math.floor(i / 5) - 8 }))
  for (const { state, data, x, z } of places) await player.command(`setblock ${x + 1} 65 ${z + 1} ${state}${data}`)
  const isThere = ({ state, x, z }: (typeof places)[number]) => player.block(`${x} 1 ${z}`).startsWith(state.split("[")[0]!)
  for (let ticks = 0; ticks < 1000; ticks += 40) {
    for (const place of places.filter(isThere)) await player.command(`fill ${place.x} 65 ${place.z} ${place.x + 2} 66 ${place.z + 2} fire keep`)
    await step(40)
  }
  check("still there", places.filter(isThere).map(({ state }) => state))
  check("fell out", itemsOf(player))
})

for (const [name, how] of [["a command breaks it", "setblock 3 65 1 air destroy"], ["it falls", "setblock 3 64 1 air"], ["a command replaces it", "setblock 3 65 1 sand"]] as const) {
  test(`what lies in suspicious sand (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 7 })
    await player.command("setblock 3 65 1 suspicious_sand{item:{id:emerald}}")
    await step()
    await player.command(how)
    await step(4)
    check("fell out", itemsOf(player))
  })
}

for (const state of ["decorated_pot{item:{id:feather,count:5}}", "red_shulker_box{Items:[{Slot:0b,id:leather,count:5}]}"]) {
  test(`what lies in a block that a piston breaks (${state.split("{")[0]})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 7 })
    await scene.place({ "1 1 0": "piston[facing=east]" })
    await player.command(`setblock 3 65 1 ${state}`)
    await step()
    await player.command("setblock 2 66 1 redstone_block")
    await step(4)
    check("the block", player.block("2 1 0"))
    check("fell out", itemsOf(player))
  })
}

test("fire: TNT beside it is primed", { timeout: 120_000 }, async ({ scene, player, step, check }) => {
  await scene.place({ "2 0 0": "netherrack", "3 1 0": "tnt" })
  await player.command("gamerule tnt_explodes true")
  await player.command("setblock 3 65 1 fire")
  for (let ticks = 0; ticks < 1500 && player.block("3 1 0").startsWith("tnt"); ticks += 5) await step(5)
  check("primed", player.entities("tnt").length)
})

test("fire: rain puts it out, but not under a roof", { repeat: 20, timeout: 120_000 }, async ({ scene, player, step, check }) => {
  await scene.place({ "2 0 0": "stone", "8 0 0": "stone", ...Object.fromEntries(["8 4 0", "7 4 0", "9 4 0", "8 4 1", "8 4 -1"].map((pos) => [pos, "stone"])) })
  await player.command("weather rain 1d")
  await step(40)
  for (const x of [3, 9]) await player.command(`setblock ${x} 65 1 fire`)
  await step(200)
  check("gone in the rain", Number(goes(player, "2 1 0")))
  check("gone under a roof", Number(goes(player, "8 1 0")))
})

test("lava: sets fire to the air near wood", { repeat: 20 }, async ({ scene, player, step, check }) => {
  const lakes = { "planks above": -6, "no wood": 0, "a roof between": 6 }
  for (const [name, x] of Object.entries(lakes)) {
    const walls = [[-1, 1, 0], [1, 1, 0], [0, 1, 1], [0, 1, -1], [0, 0, 0]].map(([dx, y, z]) => [`${x + dx!} ${y} ${z}`, "stone"])
    const roof = name === "a roof between" ? [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((z) => [`${x + dx} 2 ${z}`, "stone"])) : []
    await scene.place({ ...Object.fromEntries([...walls, ...roof]), [`${x} 1 0`]: "lava", [`${x - 1} 3 0`]: name === "no wood" ? "stone" : "oak_planks" })
  }
  await player.command("gamerule random_tick_speed 800")
  await step(150)
  for (const [name, x] of Object.entries(lakes)) {
    check(name, Number([[-2, 3, 0], [0, 3, 0], [-1, 2, 0], [-1, 3, 1], [-1, 3, -1], [-1, 4, 0]].some(([dx, y, z]) => player.block(`${x + dx!} ${y} ${z}`).startsWith("fire"))))
  }
})

for (const [name, item, blocks, at] of [
  ["flint and steel", "flint_and_steel", {}, "2 0 0"], ["fire charge", "fire_charge", {}, "2 0 0"],
  ["flint and steel, soul sand", "flint_and_steel", { "2 0 0": "soul_sand" }, "2 0 0"],
  ["flint and steel, campfire", "flint_and_steel", { "2 1 0": "campfire[lit=false]" }, "2 1 0"], ["fire charge, campfire", "fire_charge", { "2 1 0": "campfire[lit=false]" }, "2 1 0"],
  ["flint and steel, wet campfire", "flint_and_steel", { "2 1 0": "campfire[lit=false,waterlogged=true]" }, "2 1 0"],
  ["flint and steel, candle", "flint_and_steel", { "2 1 0": "candle[candles=3]" }, "2 1 0"], ["flint and steel, candle cake", "flint_and_steel", { "2 1 0": "candle_cake" }, "2 1 0"],
  ["flint and steel, TNT", "flint_and_steel", { "2 1 0": "tnt" }, "2 1 0"], ["fire charge, TNT", "fire_charge", { "2 1 0": "tnt" }, "2 1 0"],
  ["shovel, campfire", "iron_shovel", { "2 1 0": "campfire" }, "2 1 0"], ["flint and steel, side of glass", "flint_and_steel", { "2 1 0": "glass", "1 0 0": "air" }, "2 1 0"],
] as const) {
  test(`by hand: lights and puts out (${name})`, { players: ["Alice", "Bob"] }, async ({ scene, players: { Alice, Bob }, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place(blocks)
    await Bob.moveTo("0.5 1 3.5")
    await Alice.command("gamemode survival")
    await Alice.moveTo("0.5 1 0.5", { yaw: -90, pitch: 40, ground: true })
    await Alice.give(item, item === "fire_charge" ? 3 : 1, { slot: "hotbar.0" })
    await step(1)
    await Alice.use(at, { face: name.includes("side of") ? "west" : "up" })
    await step(3)
    check("the place", [Bob.block("2 1 0"), Bob.block("1 1 0")].map(kind))
    check("in the hand", Alice.inventory)
    check("Alice hears", sounds(Alice, /fire|flint|tnt|candle/))
    check("Bob hears", sounds(Bob, /fire|flint|tnt|candle/))
    check("effects", Bob.saw("effect"))
  })
}

test("by hand: breaks fire", { players: ["Alice", "Bob"] }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("netherrack", { size: 9 })
  await scene.place({ "2 1 0": "fire" })
  await Bob.moveTo("0.5 1 3.5")
  await Alice.command("gamemode survival")
  await Alice.moveTo("0.5 1 0.5", { ground: true })
  await step(1)
  await Alice.break("2 1 0", "start")
  await step(2)
  check("the place", Bob.block("2 1 0"))
  for (const player of [Alice, Bob]) check(`${player.name} sees`, player.saw("effect"))
})
