import { test, type Context, type Player } from "mpt"

type Scene = Context["scene"]
type Step = Context["step"]
type Server = Context["server"]

const STONE = { "0 0 0": "stone", "2 0 0": "stone" }

/** A block on a stone in the air, `height` above the floor, with the player beside it. */
async function hang({ scene, player }: { scene: Scene; player: Player }, block: string, height: number, more: Record<string, string> = {}, x = 2): Promise<void> {
  await scene.place({ ...STONE, [`${x} ${height} 0`]: "stone", [`${x} ${height + 1} 0`]: block, ...more })
  await player.moveTo(`${x - 2.5} ${height} 0.5`)
}

const falling = (state: string, more = "") => `{BlockState:${state}${more && `,${more}`}}`

const ANVIL = '{id:"minecraft:anvil",properties:{facing:"east"}}'

/** What a player learns: falling blocks from their start to their end, items where they appear, and the blocks at the end. */
function report(player: Player, ...places: string[]) {
  return {
    falling: player.saw("entity").filter(({ entity }) => entity.startsWith("falling_block")),
    // An item flies off in a random direction.
    items: player.saw("entity").flatMap((probe) => probe.change === "appear" && probe.type === "item" ? [{ tick: probe.tick, pos: probe.pos }] : []),
    effects: player.saw("effect"),
    blocks: Object.fromEntries(places.map((pos) => [pos, player.block(pos)])),
  }
}

/** Every digit, tick by tick. */
async function trace(server: Server, step: Step, ticks: number) {
  const seen = []
  for (let tick = 0; tick < ticks; tick++) {
    await step(1)
    for (const { pos, velocity, ground, fall, age } of await server.entities("falling_block")) seen.push({ tick, pos, velocity, ground, fall, age })
  }
  return seen
}

for (const block of [
  "sand", "gravel", "dragon_egg", "blue_concrete_powder", "suspicious_sand", "suspicious_gravel", "scaffolding[distance=7]",
  "pointed_dripstone[vertical_direction=up]", "snow[layers=3]", "powder_snow",
]) {
  test(`block: loses the stone below it (${block.replace(/\[.*/, "")})`, async ({ scene, player, step }) => {
    await hang({ scene, player }, block, 3)
    await player.break("2 3 0")
    await step(20)
  })
}

/** From one block up it does no damage, so it never cracks. */
test("block: an anvil falls one block", async ({ scene, player, step }) => {
  await hang({ scene, player }, "anvil[facing=east]", 1)
  await player.break("2 1 0")
  await step(12)
})

test("block: four sands on each other fall one after the other", async ({ scene, player, step }) => {
  await scene.place({ ...STONE, "2 3 0": "stone", "2 4 0": "sand", "2 5 0": "sand", "2 6 0": "sand", "2 7 0": "sand" })
  await player.break("2 3 0")
  await step(30)
})

test("block: sand put into the air by a player", async ({ scene, player, step, check }) => {
  await scene.place({ ...STONE, "1 3 0": "stone" })
  await player.moveTo("0.5 2 2.5")
  await player.hold("sand")
  await player.use("1 3 0", { face: "east" })
  await step(20)
  check("the sand", report(player, "2 3 0", "2 1 0"))
})

test("block: sand floats until something changes beside it", async ({ scene, player, step }) => {
  await scene.place({ ...STONE, "2 4 0": "sand", "4 4 0": "stone", "3 4 0": "stone" })
  await player.moveTo("2.5 3 2.5")
  await step(10)
  await player.break("3 4 0")
  await step(20)
})

for (const ticks of [1, 2]) {
  test(`block: a stone is below the sand again (after ${ticks})`, async ({ scene, player, step }) => {
    await hang({ scene, player }, "sand", 3)
    await player.command("setblock 3 67 1 air")
    await step(ticks)
    await player.command("setblock 3 67 1 stone")
    await step(20)
  })
}

const UNDER = {
  "": [
    "stone_slab[type=bottom]", "stone_slab[type=top]", "oak_stairs", "torch", "lantern", "short_grass", "fern", "poppy", "snow[layers=1]", "snow[layers=2]",
    "snow[layers=8]", "white_carpet", "cobweb", "vine[north=true]", "ladder", "rail", "oak_fence", "soul_sand", "farmland", "dirt_path", "honey_block",
    "slime_block", "powder_snow", "flower_pot", "light", "leaf_litter", "oak_trapdoor[half=bottom]", "crimson_roots", "glow_lichen[down=true]",
    "sculk_vein[down=true]", "candle", "hanging_roots", "bush", "firefly_bush", "tall_dry_grass", "end_rod", "glass_pane", "lightning_rod", "oak_leaves",
  ],
  ", blocks that do something": ["stone_pressure_plate", "chest", "enchanting_table", "hopper", "fire", "campfire", "tripwire"],
}
const spot = (index: number): [number, number] => [2 * (index % 7) - 4, 2 * Math.floor(index / 7) - 4]

for (const [more, blocks] of Object.entries(UNDER)) for (const [name, gap] of [["falls onto it", 1], ["lies on it", 0]] as const) {
  test(`block: which blocks give way to sand (${name}${more})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 25 })
    for (const [index, block] of blocks.entries()) {
      const [x, z] = spot(index)
      await scene.place({ [`${x} 1 ${z}`]: block, ...(gap ? { [`${x} 3 ${z}`]: "stone" } : {}), [`${x} ${2 + 2 * gap} ${z}`]: "sand" })
    }
    await player.moveTo("2.5 10 2.5")
    await player.command(gap ? "fill -4 67 -4 11 67 11 air" : "fill -4 67 -4 11 67 11 glass")
    await step(25)
    const items = player.saw("entity").filter((probe) => probe.change === "appear" && probe.type === "item")
    check("what became of it", Object.fromEntries(blocks.map((block, index) => {
      const [x, z] = spot(index)
      const item = items.find((probe) => probe.change === "appear" && Math.floor(probe.pos[0]) === x && Math.floor(probe.pos[2]) === z)
      // Without properties: the item may or may not lie on the wire.
      const [below, above] = [1, 2].map((y) => player.block(`${x} ${y} ${z}`).replace(/\[.*/, ""))
      return [block, `${below}, ${above}${item ? `, item in tick ${item.tick}` : ""}`]
    })))
  })
}

test("entity: a falling block, all digits", async ({ scene, player, server, step, check }) => {
  await hang({ scene, player }, "sand", 6)
  await player.break("2 6 0")
  check("the sand", await trace(server, step, 24))
})

test("entity: falling sand in a cobweb", async ({ scene, player, server, step, check }) => {
  await hang({ scene, player }, "sand", 5, { "2 1 0": "cobweb" })
  await player.break("2 5 0")
  check("the sand", await trace(server, step, 40))
})

test("entity: what a client hears of a long fall", async ({ scene, player, step, check }) => {
  await scene.place(STONE)
  await scene.spawn("falling_block", "2.5 40 0.5", falling('"minecraft:sand"'))
  await step(70)
  check("the sand", report(player, "2 1 0"))
})

const PIT = Object.fromEntries([1, 2, 3].flatMap((x) => [-1, 0, 1].flatMap((z) => [-3, -2, -1, 0].map((y) => [`${x} ${y} ${z}`, "stone"]))))

for (const [name, block, inside] of [
  ["sand, water", "sand", "water"], ["sand, lava", "sand", "lava"], ["sand, powder snow", "sand", "powder_snow"], ["sand, scaffolding", "sand", "scaffolding[distance=0]"],
  ["sand, berries", "sand", "sweet_berry_bush[age=3]"], ["powder, water", "blue_concrete_powder", "water"], ["scaffolding, water", "scaffolding[distance=7]", "water"],
] as const) {
  test(`block: falls into a hole (${name})`, async ({ scene, player, step, check }) => {
    await hang({ scene, player }, block, 3, { ...PIT, "2 -2 0": inside, "2 -1 0": inside, "2 0 0": inside })
    await player.break("2 3 0")
    await step(30)
    check("what became of it", report(player, "2 1 0", "2 0 0", "2 -1 0", "2 -2 0"))
  })
}

for (const [name, beside] of [["water", "water"], ["flowing water", "water[level=1]"], ["wet slab", "stone_slab[type=bottom,waterlogged=true]"], ["dry stone instead", "stone"]] as const) {
  test(`block: concrete powder lands beside water (${name})`, async ({ scene, player, step }) => {
    await hang({ scene, player }, "blue_concrete_powder", 3, { "3 0 0": "stone", "3 1 0": beside, "4 1 0": "glass", "3 1 -1": "glass", "3 1 1": "glass", "2 1 -1": "glass", "2 1 1": "glass", "1 1 0": "glass" })
    await player.break("2 3 0")
    await step(18)
  })
}

test("block: fast concrete powder stops in shallow water", async ({ scene, step, check, player }) => {
  await scene.place({ ...PIT, "2 0 0": "water" })
  await scene.spawn("falling_block", "2.5 45 0.5", falling('"minecraft:blue_concrete_powder"'))
  await step(62)
  check("the powder", report(player, "2 1 0", "2 0 0"))
})

for (const [name, block, height] of [["anvil, 3", ANVIL, 3], ["anvil, 10", ANVIL, 10], ["anvil, 25", ANVIL, 25], ["sand, 10", '"minecraft:sand"', 10]] as const) {
  test(`entity: a block falls on a golem (${name})`, async ({ scene, player, step, check }) => {
    await scene.place(STONE)
    const golem = await scene.spawn("iron_golem", "2.5 1 0.5", "{NoAI:1b}")
    await scene.spawn("falling_block", `2.5 ${height + 1} 0.5`, falling(block, block === ANVIL ? "HurtEntities:1b,FallHurtAmount:2f,FallHurtMax:40" : ""), { seed: "902766" })
    await step(46)
    check("the golem", player.saw("entity").filter(({ entity, change }) => entity === golem && (change === "hurt" || change === "state")))
    check("the block", player.block("2 1 0"))
  })
}

for (const helmet of [false, true]) {
  test(`player: an anvil falls on the head (${helmet ? "iron helmet" : "bare"})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place({ "2 7 0": "stone", "2 8 0": "anvil[facing=east]" })
    await player.command("gamemode survival")
    await player.command("gamerule natural_health_regeneration false")
    if (helmet) await player.give("iron_helmet", 1, { slot: "armor.head" })
    await player.moveTo("2.5 1 0.5", { ground: true })
    await step(1)
    await player.command("setblock 3 71 1 air")
    await step(22)
    check("health", player.health)
    check("the helmet", player.inventory["armor.head"] ?? null)
  })
}

for (const [name, state, seed, height] of [
  ["12 high, just under the chance", "anvil", "2534080", 12], ["12 high, just over it", "anvil", "902766", 12], ["chipped", "chipped_anvil", "2534080", 12],
  ["damaged", "damaged_anvil", "2534080", 12], ["2 high", "anvil", "31676", 2], ["1 high", "anvil", "31676", 1], ["5 high, under", "anvil", "364274", 5], ["5 high, over", "anvil", "197975", 5],
] as const) {
  test(`block: wear of an anvil (${name})`, async ({ scene, player, step, check }) => {
    await scene.place(STONE)
    const block = `{id:"minecraft:${state}",properties:{facing:"east"}}`
    await scene.spawn("falling_block", `2.5 ${height + 1} 0.5`, falling(block, "HurtEntities:1b,FallHurtAmount:2f,FallHurtMax:40"), { seed })
    await step(32)
    check("the anvil", report(player, "2 1 0"))
  })
}

const spike = (kind: string, count: number, top: number, more = "") =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => {
    const thickness = index === count - 1 ? "tip" : index === count - 2 ? "frustum" : index === 0 ? "base" : "middle"
    return [`2 ${top - index} 0`, `${kind}[vertical_direction=down,thickness=${thickness}${more}]`]
  }))

for (const [kind, count] of [["pointed_dripstone", 1], ["pointed_dripstone", 3], ["sulfur_spike", 3]] as const) {
  test(`block: hanging spikes fall on a golem (${count} ${kind})`, async ({ scene, player, step, check }) => {
    await scene.place({ ...STONE, "2 9 0": "stone", ...spike(kind, count, 8) })
    const golem = await scene.spawn("iron_golem", "2.5 1 0.5", "{NoAI:1b}")
    await step(1)
    await player.command("setblock 3 73 1 air")
    await step(25)
    check("the golem", player.saw("entity").filter(({ entity, change }) => entity === golem && (change === "hurt" || change === "state")))
    check("the spikes", report(player, "2 1 0"))
  })
}

for (const [name, more] of [["dry", ""], ["with water in them", ",waterlogged=true"]] as const) {
  test(`block: the second of four spikes is broken (${name})`, async ({ scene, player, step }) => {
    await scene.place({ ...STONE, "2 9 0": "stone", ...spike("pointed_dripstone", 4, 8, more) })
    await player.command("setblock 3 71 1 air")
    await step(20)
  })
}

test("block: scaffolding breaks from the bottom to the top", async ({ scene, player, step }) => {
  await scene.place({ ...STONE, "2 1 0": "dirt", "2 2 0": "scaffolding[distance=0]", "2 3 0": "scaffolding[distance=0]", "2 4 0": "scaffolding[distance=0]" })
  await player.break("2 1 0")
  await step(10)
})

test("block: an arm of scaffolding loses its tower", async ({ scene, player, step }) => {
  await scene.place({ ...STONE, "2 1 0": "scaffolding[distance=0]", "2 2 0": "scaffolding[distance=0]" })
  for (let far = 1; far <= 6; far++) await scene.place({ [`${2 + far} 2 0`]: `scaffolding[distance=${far},bottom=true]` })
  await player.break("2 1 0")
  await step(12)
})

const LEVER = "lever[face=floor,facing=east]"

for (const wait of [12, 13]) {
  test(`piston: pushes a falling sand to the side (${wait})`, async ({ scene, player, server, step, check }) => {
    await hang({ scene, player }, "sand", 5, { "0 1 0": "stone", "3 0 0": "stone", "0 2 0": LEVER, "1 2 0": "piston[facing=east]" })
    await player.break("2 5 0")
    await step(wait)
    await player.use("0 2 0")
    check("the sand", await trace(server, step, 10))
    check("in the end", report(player, "2 3 0", "3 1 0"))
  })
}

for (const wait of [13, 14, 15]) {
  test(`piston: pushes a stone below falling sand (${wait})`, async ({ scene, player, step, check }) => {
    await hang({ scene, player }, "sand", 5, { "3 0 0": "stone", "4 0 0": "stone", "0 1 0": LEVER, "1 1 0": "piston[facing=east]", "2 1 0": "stone" }, 3)
    await player.break("3 5 0")
    await step(wait)
    await player.use("0 1 0")
    await step(12)
    check("the sand", report(player, "3 1 0", "3 2 0", "4 1 0"))
  })
}

test("piston: a slime block throws a falling sand up", async ({ scene, player, server, step, check }) => {
  await scene.place({ ...STONE, "1 0 0": "stone", "1 1 0": LEVER, "2 1 0": "piston[facing=up]", "2 2 0": "slime_block", "2 7 0": "stone", "2 8 0": "sand" })
  await player.moveTo("-0.5 4 0.5")
  await player.command("setblock 3 71 1 air")
  await step(14)
  await player.use("1 1 0")
  check("the sand", await trace(server, step, 45))
})

for (const kind of ["piston", "sticky_piston"]) {
  test(`piston: goes up and down below sand (${kind})`, async ({ scene, player, step }) => {
    await scene.place({ ...STONE, "1 0 0": "stone", "1 1 0": LEVER, "2 1 0": `${kind}[facing=up]`, "2 2 0": "sand" })
    await player.use("1 1 0")
    await step(12)
    await player.use("1 1 0")
    await step(15)
  })
}

test("piston: lifts a stone below falling sand", async ({ scene, player, server, step, check }) => {
  await scene.place({ ...STONE, "1 0 0": "stone", "1 1 0": LEVER, "2 1 0": "piston[facing=up]", "2 2 0": "stone" })
  await player.moveTo("0.5 1 2.5")
  await scene.spawn("falling_block", "2.4 7 0.5", falling('"minecraft:sand"', "Motion:[0.02d,0.0d,0.01d]"))
  await step(14)
  await player.use("1 1 0")
  check("the sand", await trace(server, step, 10))
})

test("piston: pushes sand over a hole", async ({ scene, player, step }) => {
  await scene.place({ ...STONE, "3 -4 0": "stone", "0 1 0": LEVER, "1 0 0": "stone", "1 1 0": "piston[facing=east]", "2 1 0": "sand" })
  await player.use("0 1 0")
  await step(25)
})

const CUP = { "1 1 0": "glass", "3 1 0": "glass", "2 1 1": "glass", "2 1 -1": "glass" }

for (const [name, x, around] of [
  ["fire", 2.5, { "2 0 0": "netherrack", "2 1 0": "fire" }], ["lava", 2.5, { ...CUP, "2 1 0": "lava" }], ["shallow lava", 2.5, { ...CUP, "2 1 0": "lava[level=7]" }],
  ["cactus", 2.55, { "3 -1 0": "stone", "3 0 0": "sand", "3 1 0": "cactus" }],
] as [string, number, Record<string, string>][]) {
  test(`entity: a falling block touches what hurts (${name})`, async ({ scene, player, step, check }) => {
    await scene.place({ ...STONE, ...around })
    await scene.spawn("falling_block", `${x} 3 0.5`, falling('"minecraft:sand"'))
    await step(14)
    check("the sand", report(player, "2 1 0"))
  })
}

for (const [floor, drag] of [["soul_sand", "false"], ["magma_block", "true"]] as const) {
  for (const [type, data] of [["falling_block", falling('"minecraft:sand"')], ["item", '{Item:{id:"minecraft:stone",count:1}}'], ["cow", "{}"]] as const) {
    test(`bubbles: ${type} above ${floor}`, async ({ scene, server, step, check }) => {
      const column: Record<string, string> = { "2 0 0": floor }
      for (let y = 1; y <= 8; y++) {
        column[`2 ${y} 0`] = `bubble_column[drag=${drag}]`
        for (const side of ["1 Y 0", "3 Y 0", "2 Y -1", "2 Y 1"]) column[side.replace("Y", `${y}`)] = "stone"
      }
      await scene.place(column)
      await scene.spawn(type, "2.5 11 0.5", data, { seed: "1" })
      const seen = []
      for (let tick = 0; tick < 40; tick++) {
        await step(1)
        for (const { pos, velocity, fall } of await server.entities(type)) seen.push({ tick, pos, velocity, fall })
      }
      check("its way", seen)
    })
  }
}

for (const [name, y, age, more] of [["below the world", -120, 95, ""], ["above the world", 270, 95, ""], ["after 600 ticks", 8, 595, ",NoGravity:1b"], ["no item", 8, 595, ",NoGravity:1b,DropItem:0b"]] as const) {
  test(`entity: a falling block becomes too old (${name})`, async ({ scene, player, step, check }) => {
    await scene.place(STONE)
    const height = Math.max(-120, Math.min(y, 270))
    await player.command(`tp Tester 1 ${height + 66} 1`)
    await step(1)
    await scene.spawn("falling_block", `2.5 ${y} 0.5`, falling('"minecraft:sand"', `Time:${age}${more}`))
    await step(20)
    check("the sand", report(player))
  })
}

for (const [name, block, more, below] of [
  ["no data", "", "", "stone"], ["unknown block", '{Name:"minecraft:stone"}', "", "stone"], ["poppy, stone", '"minecraft:poppy"', "", "stone"], ["poppy, grass", '"minecraft:poppy"', "", "grass_block"],
  ["half a door", '"minecraft:oak_door"', "", "stone"], ["without gravity, slime", '"minecraft:sand"', "NoGravity:1b,Motion:[0d,-0.3d,0d]", "slime_block"], ["CancelDrop", '"minecraft:sand"', "CancelDrop:1b", "stone"], ["east", '"minecraft:sand"', "Motion:[0.1d,0.2d,0d]", "stone"],
] as const) {
  test(`entity: summoned falling block (${name})`, async ({ scene, player, step, check }) => {
    await scene.place({ ...STONE, "2 0 0": below, "3 0 0": "stone", "4 0 0": "stone" })
    await scene.spawn("falling_block", "2.5 5 0.5", block ? falling(block, more) : "{}")
    await step(25)
    check("the block", report(player, "2 1 0", "3 1 0", "4 1 0"))
  })
}

test("entity: a falling chest brings its content", async ({ scene, player, step, check }) => {
  await scene.place(STONE)
  await scene.spawn("falling_block", "2.5 4 0.5", falling('"minecraft:chest"', 'TileEntityData:{Items:[{Slot:4b,id:"minecraft:diamond",count:3}]}'))
  await step(20)
  check("the chest", await player.open("2 1 0"))
})

test("entity: sand on the edge of a block above a hole", async ({ scene, player, step, check }) => {
  await scene.place({ ...STONE, "3 -3 0": "stone" })
  await scene.spawn("falling_block", "3.2 5 0.5", falling('"minecraft:sand"'))
  await scene.spawn("falling_block", "2.9 8 0.5", falling('"minecraft:gravel"'))
  await step(30)
  check("the blocks", report(player, "2 1 0", "3 1 0", "3 -2 0"))
})

test("entity: no items from blocks that cannot land", async ({ scene, player, step, check }) => {
  await hang({ scene, player }, "anvil[facing=east]", 3, { "2 1 0": "torch" })
  await player.command("gamerule entity_drops false")
  await player.break("2 3 0")
  await step(20)
  check("the anvil", report(player, "2 1 0"))
  await player.command("gamerule entity_drops true")
})

test("block: a clicked dragon egg goes somewhere else", { repeat: 20 }, async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 35 })
  await scene.place({ "2 1 0": "dragon_egg" })
  await player.use("2 1 0", { face: "west" })
  await step(1)
  let found: number[] = []
  for (let x = -14; x <= 18; x++) for (let z = -16; z <= 16; z++) for (let y = 1; y <= 2; y++) if (player.block(`${x} ${y} ${z}`) === "dragon_egg") found = [x - 2, z]
  check("east", found[0] ?? -100)
  check("south", found[1] ?? -100)
})

// The lamps have no power. They go out as soon as something tells them to look, while hanging sand notices any other shape beside it.
for (const [floor, ticks] of [["redstone_lamp[lit=true]", 8], ["sand", 4]] as const) {
  test(`block: whom a dragon egg tells where it was and where it is (${floor.replace(/\[.*/, "")})`, async ({ scene, player, step, check }) => {
    await scene.floor(floor, { size: 35 })
    await scene.place({ "2 1 0": "dragon_egg" })
    await player.use("2 1 0", { face: "west" })
    await step(ticks)
    check("below the old place", player.block("2 0 0"))
    for (let x = -14; x <= 18; x++) for (let z = -16; z <= 16; z++) if (player.block(`${x} 1 ${z}`) === "dragon_egg") check("below the new place", player.block(`${x} 0 ${z}`))
  })
}

for (const block of ["anvil", "damaged_anvil", "pointed_dripstone", "sulfur_spike", "icicle", "sand", "stone"]) {
  test(`player: what the message says about a death below a falling block (${block})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 5 })
    await player.command("gamemode survival")
    await player.moveTo("0.5 1 0.5", { ground: true })
    await step(1)
    await player.command("damage @s 19 minecraft:generic")
    await step(22)
    await scene.spawn("falling_block", "0.5 6 0.5", falling(`{id:"minecraft:${block}"}`, "HurtEntities:1b,FallHurtAmount:2f,FallHurtMax:40"), { seed: "902766" })
    await step(25)
    check("messages", player.messageKeys())
  })
}

/** Without the pitch, which is random. */
const pains = (player: Player) => [
  player.saw("entity").filter(({ change }) => change === "hurt"), player.saw("sound").flatMap(({ tick, sound }) => /fall$/.test(sound) ? [{ tick, sound }] : []),
]

const TIP = "vertical_direction=up,thickness=tip"

for (const [name, spike, top, heights, attributes] of [
  ["pointed_dripstone", `pointed_dripstone[${TIP}]`, 1.6875, [0.4, 0.6, 1.1, 2.3, 5, 6.9], {}], ["sulfur_spike", `sulfur_spike[${TIP}]`, 1.6875, [0.6, 5], {}],
  ["icicle", `icicle[${TIP}]`, 1.6875, [0.6, 5], {}], ["a thick part", "pointed_dripstone[vertical_direction=up,thickness=frustum]", 2, [5], {}],
  ["armor 20", `pointed_dripstone[${TIP}]`, 1.6875, [5], { armor: 20 }], ["safe_fall_distance 6", `pointed_dripstone[${TIP}]`, 1.6875, [5], { safe_fall_distance: 6 }],
  ["fall_damage_multiplier 0.4", `pointed_dripstone[${TIP}]`, 1.6875, [5], { fall_damage_multiplier: 0.4 }],
] as const) {
  for (const height of heights) {
    test(`player: falls onto a standing spike (${name}, ${height} blocks)`, async ({ scene, player, step, check }) => {
      await scene.floor("stone", { size: 5 })
      await scene.place({ "0 1 0": spike })
      await player.command("gamemode survival")
      await player.command("gamerule natural_health_regeneration false")
      for (const [attribute, base] of Object.entries(attributes)) await player.command(`attribute @s ${attribute} base set ${base}`)
      await player.command(`tp Tester 1.5 ${64 + top + height} 1.5`)
      await step(1)
      await player.moveTo(`0.5 ${top + height / 2} 0.5`, { ground: false })
      await step(1)
      await player.moveTo(`0.5 ${top} 0.5`, { ground: true })
      await step(2)
      check("health and spike", [player.health, player.block("0 1 0")])
    })
  }
}

test("player: dies on a standing spike", { players: ["Alice", "Bob"] }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await scene.place({ "0 1 0": `pointed_dripstone[${TIP}]` })
  await Bob.moveTo("1.5 1 1.5")
  await Alice.command("gamemode survival")
  await Alice.command("tp Alice 1.5 77.6875 1.5")
  await step(1)
  for (const y of [9, 5]) {
    await Alice.moveTo(`0.5 ${y} 0.5`, { ground: false })
    await step(1)
  }
  await Alice.moveTo("0.5 1.6875 0.5", { ground: true })
  await step(2)
  check("what Bob learns", [Bob.messageKeys(), pains(Bob)])
})

for (const [block, height] of [["pointed_dripstone", 5], ["pointed_dripstone", 1], ["sulfur_spike", 5], ["icicle", 5]] as const) {
  test(`entity: a cow falls onto a standing spike (${block}, ${height} blocks)`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 5 })
    await scene.place({ "0 1 0": `${block}[${TIP}]` })
    await player.moveTo("1.5 1 1.5")
    await scene.spawn("cow", `0.5 ${1.6875 + height} 0.5`, "{Health:40f,attributes:[{id:max_health,base:40d},{id:movement_speed,base:0d}]}")
    await step(22)
    check("the cow", (await server.entities("cow")).map(({ health, pos }) => [health, pos]))
    check("what the player learns", pains(player))
  })
}
