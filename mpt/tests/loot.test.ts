import { test, type Context, type Player } from "mpt"
import { answers } from "./data/answers.ts"
import { build, contents as itemsIn, moves, put, world } from "./data/containers.ts"

const POS = "2 1 0"
const AT = "3 65 1"
const WEST = { face: "west" } as const

const get = `data get block ${AT}`
const setblock = (state: string): string => `setblock ${AT} ${state}`
const holding = (table: string, seed?: string): string => `{LootTable:"minecraft:${table}"${seed === undefined ? "" : `,LootTableSeed:${seed}L`}}`

/** One that is small, one with all 64 bits, of which only 48 count, and two more. */
const SEEDS = ["1", "-7046029254386353131", "4242424242", "987654321987654321"]

const CHESTS: Record<string, readonly string[]> = {
  "villages, houses": ["desert", "plains", "savanna", "snowy", "taiga"].map((kind) => `village/village_${kind}_house`),
  "villages, work": ["armorer", "butcher", "cartographer", "fisher", "fletcher", "mason", "shepherd", "tannery", "temple", "toolsmith", "weaponsmith"].map((kind) => `village/village_${kind}`),
  "underground": ["simple_dungeon", "abandoned_mineshaft", "stronghold_corridor", "stronghold_crossing", "stronghold_library", "ancient_city", "ancient_city_ice_box"],
  "on land": ["desert_pyramid", "jungle_temple", "igloo_chest", "pillager_outpost", "woodland_mansion", "ruined_portal", "spawn_bonus_chest"],
  "at sea": ["buried_treasure", "shipwreck_supply", "shipwreck_treasure"],
  "nether and end": ["nether_bridge", "bastion_bridge", "bastion_hoglin_stable", "bastion_other", "bastion_treasure", "end_city_treasure"],
  "trial chambers": ["corridor", "entrance", "intersection", "intersection_barrel", "supply"].map((room) => `trial_chambers/${room}`),
  "vaults": ["reward", "reward_common", "reward_rare", "reward_unique"].map((name) => `trial_chambers/${name}`),
  "ominous vaults": ["reward_ominous", "reward_ominous_common", "reward_ominous_rare", "reward_ominous_unique"].map((name) => `trial_chambers/${name}`),
  // The world of the tests has no structures, so no map is found and the item is left out.
  "maps to nowhere": ["shipwreck_map", "underwater_ruin_big", "underwater_ruin_small", "abandoned_camp_common_chest", "abandoned_camp_secret_chest"],
}

async function stand({ scene, player }: Context, blocks: Record<string, string> = {}): Promise<void> {
  await scene.floor("stone", { size: 7 })
  if (Object.keys(blocks).length) await scene.place(blocks)
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
}

/** What is in the block after somebody has opened it. */
async function opened(context: Context, state: string): Promise<string> {
  const { player, step } = context
  await player.command(setblock("air"))
  await player.command(setblock(state))
  await step()
  await player.use(POS, WEST)
  await step()
  return (await answers(context, [get]))[0]!.replace(/^.*? -> /, "")
}

/** For every table and seed the items of such a block. */
async function contents(context: Context, block: string, tables: readonly string[]): Promise<Record<string, string>> {
  const found: Record<string, string> = {}
  for (const table of tables) for (const seed of SEEDS) found[`${table} ${seed}`] = await opened(context, `${block}${holding(table, seed)}`)
  return found
}

/** What lies around, however it was split when it fell. */
function dropped(player: Player): string[] {
  const counts = new Map<string, number>()
  const told = new Set<string>()
  for (const probe of player.saw("entity")) {
    if (probe.change !== "equip" || probe.slot !== "item" || !probe.item || told.has(probe.entity)) continue
    told.add(probe.entity)
    counts.set(probe.item, (counts.get(probe.item) ?? 0) + (probe.count ?? 1))
  }
  return [...counts].map(([item, count]) => `${count} ${item}`).sort()
}

for (const [where, tables] of Object.entries(CHESTS)) {
  test(`loot: contents of a chest (${where})`, async (context) => {
    await stand(context)
    context.check("contents", await contents(context, "chest[facing=west]", tables.map((table) => `chests/${table}`)))
  })
}

test("loot: contents of a barrel", async (context) => {
  await stand(context)
  context.check("contents", await contents(context, "barrel[facing=west]", ["barrels/abandoned_camp_barrel", "chests/simple_dungeon"]))
})

test("loot: contents of a dispenser", async (context) => {
  await stand(context)
  const tables = ["dispensers/trial_chambers/chamber", "dispensers/trial_chambers/corridor", "dispensers/trial_chambers/water", "chests/jungle_temple_dispenser", "chests/shipwreck_treasure"]
  context.check("contents", await contents(context, "dispenser[facing=west]", tables))
})

test("loot: contents of a decorated pot", async (context) => {
  // Nobody can open a pot, but the comparator behind it looks into it.
  await stand(context, { "3 1 0": "comparator[facing=west]" })
  const read: string[] = []
  for (const seed of [...SEEDS, "5", "6", "7"]) {
    read.push(...(await answers(context, [setblock(`decorated_pot${holding("pots/trial_chambers/corridor", seed)}`)])))
    await context.step(3)
    read.push(...(await answers(context, [get, setblock("air")])))
  }
  context.check("answers", read)
})

for (const item of ["stick", "arrow"]) {
  test(`loot: somebody clicks a decorated pot that nobody has looked into (${item})`, async (context) => {
    await stand(context)
    const { player, step, check } = context
    await player.command(setblock(`decorated_pot${holding("pots/trial_chambers/corridor", "1")}`))
    await player.command(`item replace entity @s hotbar.0 with ${item} 9`)
    await step()
    for (let click = 0; click < 3; click++) {
      await player.use(POS, WEST)
      await step(5)
    }
    check("bag and pot", [player.inventory, ...(await answers(context, [get]))])
  })
}

test("loot: an item that cannot wear out", async (context) => {
  await stand(context)
  // It is a compass, which the table also wears.
  context.check("contents", await opened(context, `barrel[facing=west]${holding("chests/trial_chambers/intersection_barrel", "4461970")}`))
})

test("loot: tables that call others", async (context) => {
  await stand(context)
  const { player, server, step, check } = context
  const table = (entry: object, rolls = 1) => ({ pools: [{ rolls, entries: [entry] }] })
  const calling = (name: string) => table({ type: "minecraft:loot_table", value: `t:${name}` })
  const reloaded = async (tables: Record<string, object>): Promise<string> => {
    await server.addPack("tables", Object.fromEntries(Object.entries(tables).map(([name, content]) => [`data/t/loot_table/${name}.json`, content])))
    const before = player.messages().length
    await player.command("reload")
    await step()
    return player.messages().slice(before).includes("Reload failed; keeping old data") ? "fails" : "works"
  }
  const chain = Object.fromEntries(Array.from({ length: 24 }, (_, k) => [`chain${k}`, k < 23 ? calling(`chain${k + 1}`) : table({ type: "minecraft:item", name: "minecraft:stick" }, 3)]))
  check("chain", [await reloaded(chain), await opened(context, `chest[facing=west]{LootTable:"t:chain0",LootTableSeed:5L}`)])
  check("itself", await reloaded({ ...chain, itself: calling("itself") }))
  check("circle", await reloaded({ ...chain, one: calling("two"), two: calling("one") }))
})

test("loot: without a seed the table goes on in its sequence", async (context) => {
  await stand(context)
  const { player } = context
  const [dungeon, igloo] = ["chests/simple_dungeon", "chests/igloo_chest"]
  const read: string[] = []
  const look = async (table: string, seed?: string): Promise<void> => {
    read.push(`${table} ${seed ?? "no seed"} -> ${await opened(context, `chest[facing=west]${holding(table, seed)}`)}`)
  }
  for (const start of ["5", "5", "6"]) {
    await player.command(`random reset minecraft:${dungeon} ${start}`)
    await player.command(`random reset minecraft:${igloo} ${start}`)
    await look(dungeon)
    await look(dungeon, "0")
    await look(igloo)
    await look(dungeon, "9")
    await look(dungeon)
  }
  context.check("contents", read)
})

test("loot: a mineshaft in sulfur caves has another disc", async (context) => {
  await stand(context)
  const found: string[] = []
  // Plains last: the next test on this server finds the biomes as they are left here.
  for (const biome of ["sulfur_caves", "plains"]) {
    await context.player.command(`fillbiome 0 64 0 7 71 7 ${biome}`)
    for (const seed of SEEDS) found.push(await opened(context, `chest[facing=west]${holding("chests/abandoned_mineshaft", seed)}`))
  }
  context.check("contents", found)
})

test("loot: a table and items in one chest", async (context) => {
  await stand(context)
  context.check("answers", await answers(context, [
    setblock("chest[facing=west]{Items:[{Slot:3b,id:stick,count:1}]}"),
    `data merge block ${AT} ${holding("chests/simple_dungeon", "5")}`, get, `item replace block ${AT} container.0 with stone`, get,
  ]))
})

test("loot: what makes it (a comparator beside it)", async (context) => {
  await stand(context, { "3 1 0": "comparator[facing=west]" })
  const chest = setblock(`chest[facing=west]${holding("chests/simple_dungeon", "5")}`)
  const read = await answers(context, [chest])
  await context.step(3)
  read.push(...(await answers(context, [get, "data get block 4 65 1 OutputSignal", "setblock 4 65 1 air", setblock("air"), chest, get])))
  context.check("answers", read)
})

test("loot: what makes it (a hopper below, and a signal)", async (context) => {
  await stand(context, { "2 0 0": "hopper" })
  const { player, step } = context
  const read = await answers(context, [setblock(`chest[facing=west]${holding("chests/simple_dungeon", "5")}`)])
  await step(2)
  read.push(...(await answers(context, [get, "data get block 3 64 1 Items"])))
  await player.command(setblock("air"))
  await player.command("setblock 3 64 1 stone")
  read.push(...(await answers(context, [setblock(`dispenser[facing=up]${holding("chests/jungle_temple_dispenser", "5")}`), get, "setblock 3 65 2 redstone_block"])))
  await step(6)
  // Which slot fires is random, so only the table is asked for.
  read.push(...(await answers(context, [`${get} LootTable`])))
  context.check("answers", read)
})

const DUNGEON = holding("chests/simple_dungeon", "5")
const LEFT = `chest[facing=west,type=left]${DUNGEON}`
const RIGHT = `chest[facing=west,type=right]${holding("chests/simple_dungeon", "6")}`

/** Sets blocks with data in this order, waits, and reads what all of them keep. */
async function after(context: Context, ticks: number, blocks: Record<string, string>, more: readonly string[] = []): Promise<string[]> {
  const { player, step } = context
  for (const [pos, block] of Object.entries(blocks)) await player.command(`setblock ${world(pos)} ${block}`)
  for (const command of more) await player.command(command)
  await step(ticks)
  return answers(context, Object.keys(blocks).map((pos) => `data get block ${world(pos)}`))
}

test("loot: a hopper takes from a chest that nobody opened", async (context) => {
  await build(context, { "2 2 0": "hopper[facing=down]", "2 1 0": "chest" })
  await context.player.command(`setblock ${world("2 3 0")} chest${DUNGEON}`)
  context.check("tick by tick", await moves(context, ["2 3 0", "2 2 0", "2 1 0"], 60))
})

test("loot: a hopper puts something into a chest that nobody opened", async (context) => {
  await build(context, { "2 3 0": "hopper[facing=down]" })
  await context.player.command(`setblock ${world("2 2 0")} chest${DUNGEON}`)
  await put(context, "2 3 0", ["stick", 3])
  context.check("tick by tick", await moves(context, ["2 3 0", "2 2 0"], 40))
})

test("loot: hoppers that have nothing to do", async (context) => {
  await build(context, {})
  context.check("empty, above a chest", await after(context, 20, { "2 2 0": "hopper[facing=down]", "2 1 0": `chest${DUNGEON}` }))
  context.check("without a turn, below one", await after(context, 20, { "5 0 0": "redstone_block", "5 1 0": "hopper[facing=down,enabled=false]", "5 2 0": `chest${DUNGEON}` }))
  context.check("full, below one", await after(context, 20, { "2 1 4": "hopper[facing=down]{Items:[" + [0, 1, 2, 3, 4].map((slot) => `{Slot:${slot}b,id:dirt,count:64}`).join() + "]}", "2 2 4": `chest${DUNGEON}` }))
  context.check("with a table of its own", await after(context, 20, { "5 1 4": `hopper[facing=down]${DUNGEON}` }))
  context.check("the same without a turn", await after(context, 20, { "5 0 6": "redstone_block", "5 1 6": `hopper[facing=down,enabled=false]${DUNGEON}` }))
})

test("loot: hoppers and a comparator at a double chest that nobody opened", async (context) => {
  await build(context, {})
  context.check("below", await after(context, 4, { "2 2 1": LEFT, "2 2 0": RIGHT, "2 1 1": "hopper[facing=down]" }))
  context.check("above", await after(context, 4, { "2 2 5": LEFT, "2 2 4": RIGHT, "2 3 5": "hopper[facing=down]{Items:[{Slot:0b,id:stick,count:1}]}" }))
  context.check("beside", await after(context, 4, { "5 1 5": LEFT, "5 1 4": RIGHT, "6 1 5": "comparator[facing=west]" }))
})

test("loot: machines with a table, and one that puts something into a chest with one", async (context) => {
  const { player, step } = context
  await build(context, {})
  const found: Record<string, unknown> = {}
  for (const [index, block] of ["dispenser", "dropper", "crafter"].entries()) {
    const [pos, power] = [`${index * 2} 1 3`, `${index * 2} 1 4`]
    await player.command(`setblock ${world(pos)} ${block}${DUNGEON}`)
    await player.command(`setblock ${world(power)} redstone_block`)
    await step(8)
    // What comes out is random, so only the table is asked for.
    found[block] = await answers(context, [`data get block ${world(pos)} LootTable`])
  }
  await player.command(`setblock ${world("0 1 7")} chest${DUNGEON}`)
  await player.command(`setblock ${world("1 1 7")} dropper[facing=west]{Items:[{Slot:0b,id:stick,count:2}]}`)
  await player.command(`setblock ${world("2 1 7")} redstone_block`)
  await step(8)
  found["into a chest"] = await itemsIn(context, ["0 1 7", "1 1 7"])
  context.check("found", found)
})

test("loot: a crafter with a table beside hoppers and a comparator", async (context) => {
  await build(context, {})
  const crafter = `crafter${DUNGEON}`
  context.check("a hopper above", await after(context, 4, { "2 1 0": crafter, "2 2 0": "hopper[facing=down]{Items:[{Slot:0b,id:stick,count:1}]}" }))
  context.check("a hopper below", await after(context, 4, { "2 2 4": crafter, "2 1 4": "hopper[facing=down]" }))
  context.check("a comparator", await after(context, 4, { "6 1 0": "comparator[facing=west]", "5 1 0": crafter }))
})

test("loot: where a thing goes when its slot gets loot", async (context) => {
  const { player, step } = context
  await build(context, {})
  const given = async (block: string, seed: string, source = "hopper"): Promise<string> => {
    await player.command(`setblock ${world("2 1 0")} air`)
    await player.command(`setblock ${world("3 1 0")} air`)
    await player.command(`setblock ${world("2 1 0")} ${block}${holding("chests/simple_dungeon", seed)}`)
    await player.command(`setblock ${world("3 1 0")} ${source}[facing=west]{Items:[{Slot:0b,id:stick,count:1}]}`)
    if (source === "dropper") await player.command(`setblock ${world("4 1 0")} redstone_block`)
    await step(8)
    await player.command(`setblock ${world("4 1 0")} air`)
    return (await itemsIn(context, ["2 1 0", "3 1 0"])).join(" | ")
  }
  const found: Record<string, string> = {}
  for (const seed of ["1", "2", "3", "4", "7", "8", "9", "10"]) found[`chest ${seed}`] = await given("chest", seed)
  for (const block of ["dispenser", "dropper", "hopper[facing=down]", "crafter"]) for (const seed of ["5", "6", "7"]) found[`${block} ${seed}`] = await given(block, seed)
  for (const block of ["chest", "dispenser", "hopper[facing=down]", "crafter"]) found[`from a dropper: ${block}`] = await given(block, "5", "dropper")
  await given("crafter", "5")
  await player.command(`setblock ${world("2 1 0")} crafter${holding("chests/simple_dungeon", "5").replace("}", ",disabled_slots:[I;0,1]}")}`)
  await player.command(`item replace block ${world("3 1 0")} container.0 with stick`)
  await step(10)
  found["closed slots"] = (await itemsIn(context, ["2 1 0", "3 1 0"])).join(" | ")
  context.check("found", found)
})

test("loot: a comparator that is there before a double chest", async (context) => {
  await build(context, {})
  context.check("one half after the other", await after(context, 4, { "6 1 5": "comparator[facing=west]", "5 1 5": LEFT, "5 1 4": RIGHT }))
  context.check("the other half first", await after(context, 4, { "6 1 1": "comparator[facing=west]", "5 1 0": RIGHT, "5 1 1": LEFT }))
})

/** The comparator only looks again because of the last block. */
async function readWith(context: Context, blocks: Record<string, string>): Promise<string> {
  await context.player.command(`fill ${world("1 1 0")} ${world("6 3 3")} air`)
  const all = await after(context, 6, { ...blocks, "4 1 1": "comparator[facing=west]", "5 1 1": "stone" })
  const kept = all.filter((answer) => answer.includes("LootTable: ")).length
  return `${kept} with a table, ${/OutputSignal: \d+/.exec(all.at(-2)!)?.[0]}`
}

test("loot: a comparator with something between it and a chest", async (context) => {
  await build(context, {})
  const found: Record<string, string> = {}
  for (const block of ["air", "glass", "chest", "barrel", "crafter", "dropper", "composter", "cauldron", "redstone_block", "stone", "smooth_stone"]) {
    found[block] = await readWith(context, { "2 1 1": `chest${DUNGEON}`, "3 1 1": block })
  }
  found["stone with a lever"] = await readWith(context, { "2 1 1": `chest${DUNGEON}`, "3 1 1": "stone", "3 2 1": "lever[face=floor,powered=true]" })
  context.check("found", found)
})

test("loot: a comparator beside a chest with something on top", async (context) => {
  await build(context, {})
  const found: Record<string, string> = {}
  for (const lid of ["air", "glass", "stone", "crafter", "dropper", "barrel", "hopper", "chest", "redstone_block", "oak_slab[type=bottom]", "soul_sand"]) {
    found[lid] = await readWith(context, { "3 1 1": `chest${DUNGEON}`, "3 2 1": lid })
  }
  const filled = "{Items:[{Slot:0b,id:stone,count:64}]}"
  found["stone on a full slot"] = await readWith(context, { "3 1 1": `chest${filled}`, "3 2 1": "stone" })
  found["stone on a trapped chest"] = await readWith(context, { "3 1 1": `trapped_chest${DUNGEON}`, "3 2 1": "stone" })
  found["stone on a barrel"] = await readWith(context, { "3 1 1": `barrel${DUNGEON}`, "3 2 1": "stone" })
  found["stone on a chest behind stone"] = await readWith(context, { "2 1 1": `chest${DUNGEON}`, "2 2 1": "stone", "3 1 1": "stone" })
  const [left, right] = [LEFT, RIGHT].map((half) => half.replace("facing=west", "facing=east")) as [string, string]
  const lids: Record<string, Record<string, string>> = { nowhere: {}, here: { "3 2 1": "stone" }, north: { "3 2 0": "stone" }, south: { "3 2 2": "stone" } }
  for (const [name, lid] of Object.entries(lids)) {
    found[`double chest to the south, stone ${name}`] = await readWith(context, { "3 1 1": left, "3 1 2": right, ...lid })
    found[`double chest to the north, stone ${name}`] = await readWith(context, { "3 1 1": right, "3 1 0": left, ...lid })
  }
  context.check("found", found)
})

test("loot: what makes it (both halves of a chest)", async (context) => {
  await stand(context)
  const { player, step } = context
  const read = await answers(context, [
    `setblock 3 65 1 chest[facing=west,type=left]${holding("chests/simple_dungeon", "5")}`,
    `setblock 3 65 0 chest[facing=west,type=right]${holding("chests/simple_dungeon", "6")}`,
  ])
  await player.use(POS, WEST)
  await step()
  read.push(...(await answers(context, [get, "data get block 3 65 0"])))
  context.check("answers", read)
})

test("loot: a copy of a chest has the same", async (context) => {
  await stand(context)
  const read = await answers(context, [setblock(`chest[facing=west]${holding("chests/simple_dungeon", "5")}`), "clone 3 65 1 3 65 1 3 65 3", get, "data get block 3 65 3"])
  read.push(...(await answers(context, [`item replace block ${AT} container.0 with stick`, "item replace block 3 65 3 container.0 with stick", get, "data get block 3 65 3"])))
  context.check("answers", read)
})

for (const block of ["chest", "barrel", "decorated_pot"]) {
  test(`loot: falls out of a block that nobody opened (${block})`, async (context) => {
    const { player, step, check } = context
    await stand(context)
    await player.command("gamerule block_drops true")
    const table = block === "decorated_pot" ? "pots/trial_chambers/corridor" : "chests/simple_dungeon"
    await player.command(setblock(`${block}${holding(table, "5")}`))
    await player.command("gamemode creative")
    await step()
    await player.break(POS)
    await step(2)
    check("dropped", dropped(player))
  })
}

for (const [block, table] of [["suspicious_sand", "desert_pyramid"], ["suspicious_sand", "desert_well"], ["suspicious_gravel", "trail_ruins_common"], ["suspicious_gravel", "trail_ruins_rare"]] as const) {
  test(`loot: brushed out of a block (${table})`, async (context) => {
    const { player, step, check } = context
    await stand(context)
    // Servers can say that they do not know an item only when it is held like this.
    await player.hold("brush", 1, { slot: 8 })
    await player.select(0)
    await player.command("give @s brush")
    await step()
    const found: string[] = []
    for (const seed of SEEDS) {
      await player.command(setblock(`${block}${holding(`archaeology/${table}`, seed)}`))
      await player.moveTo("0.5 1 0.5", { yaw: -90, pitch: 38, ground: true })
      await step()
      await player.use(POS, WEST)
      await step(12)
      found.push(...(await answers(context, [get])))
      await step(110)
      found.push(player.block(POS), ...dropped(player))
      // One use of the brush lasts 200 ticks, which is longer than one block takes.
      await player.select(1)
      await step()
      await player.select(0)
    }
    check("found", found)
  })
}

test("loot: /loot", async (context) => {
  await stand(context)
  const { player } = context
  const table = "loot minecraft:chests/simple_dungeon"
  const read = await answers(context, [
    "random reset minecraft:chests/simple_dungeon 5", setblock("chest[facing=west]{Items:[{Slot:1b,id:bone,count:60}]}"),
    `loot insert ${AT} ${table}`, get, `loot replace block ${AT} container.20 ${table}`, get, `loot replace block ${AT} container.0 3 ${table}`, get,
    `loot insert 0 65 0 ${table}`, `loot insert ${AT} loot minecraft:chests/none`, `loot give @s ${table}`,
  ], true)
  context.check("answers", read)
  context.check("bag", player.inventory)
})
