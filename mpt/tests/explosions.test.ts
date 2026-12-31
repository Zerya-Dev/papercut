import { test, type Context, type Player } from "mpt"

type Server = Context["server"]

/** Every digit of whatever is there. Blocks throw items and experience to a side that nobody can know, so such items count only at first. */
const all = async (server: Server, { items = false } = {}) => (await server.entities()).filter(({ type, age }) => type !== "item" || age === 0 || items).map(({ type, pos, velocity, ground, age, ...rest }) => ({
  type, pos, velocity: age! > 0 || type === "tnt" ? velocity : type === "item" ? [velocity![1]] : undefined, ground, health: "health" in rest ? rest.health : undefined,
}))

/**
 * The next draws of the world are the same in every run. Nobody is there for whom vanilla would look for places to spawn, which draws from
 * the same source.
 */
async function begin(player: Player, server: Server) {
  await player.command("gamemode spectator")
  await server.spawnInChunk([0, 0], "monster", { seed: "42", times: 1 })
}

/** TNT that hops to a side which only the state of the world's source decides. */
async function probe({ player, server, step }: Pick<Context, "player" | "server" | "step">) {
  await player.command("setblock 1 84 1 redstone_block")
  await player.command("setblock 1 84 2 tnt")
  await step(1)
  return (await server.entities("tnt")).at(-1)?.velocity ?? "not lit"
}

const around = (size: number, from: number, to: number, block: string) => {
  const blocks: Record<string, string> = {}
  for (let x = -size; x <= size; x++) for (let y = from; y <= to; y++) for (let z = -size; z <= size; z++) blocks[`${x} ${y} ${z}`] = block
  return blocks
}

const CENTER = "0.5 1 0.5"

const GROUNDS: Record<string, { blocks: Record<string, string>; pos?: string; data?: string }> = {
  "nothing": { blocks: {} },
  "stone": { blocks: around(5, -3, 0, "stone") },
  "dirt all around": { blocks: { ...around(4, -3, 4, "dirt"), "0 1 0": "air" } },
  "obsidian": { blocks: around(4, -1, 0, "obsidian") },
  "in water": { blocks: { ...around(3, -1, 0, "dirt"), ...around(1, 1, 1, "water") } },
  "beside water": { blocks: { ...around(4, -1, 0, "stone"), "1 1 0": "water", "2 1 0": "dirt", "0 1 1": "oak_fence[waterlogged=true]", "0 1 2": "oak_stairs[waterlogged=true]" } },
  "glass, sand and gravel": { blocks: { ...around(3, -2, -2, "glass"), ...around(3, -1, -1, "sand"), ...around(3, 0, 0, "gravel") } },
  "off the middle": { blocks: around(5, -3, 0, "stone"), pos: "0.13 1.4 0.77" },
  "power 1": { blocks: around(3, -2, 0, "dirt"), data: "explosion_power:1f" },
  "power 9.5": { blocks: around(7, -4, 0, "dirt"), data: "explosion_power:9.5f" },
  "power 0": { blocks: around(2, -1, 0, "dirt"), data: "explosion_power:0f" },
}

for (const [name, { blocks, pos, data }] of Object.entries(GROUNDS)) {
  test(`explosion: takes blocks (${name})`, { timeout: 60_000 }, async (context) => {
    const { scene, player, server, step, check } = context
    await scene.place(blocks)
    await player.command("gamerule block_drops true")
    await step(1)
    await begin(player, server)
    await scene.spawn("tnt", pos ?? CENTER, `{fuse:1${data ? `,${data}` : ""}}`)
    await step(1)
    check("what lies around", await all(server))
    check("the next draw", await probe(context))
  })
}

const WALLS: Record<string, Record<string, string>> = {
  "free": {}, "wall": { "3 1 -1": "obsidian", "3 1 0": "obsidian", "3 1 1": "obsidian", "3 2 -1": "obsidian", "3 2 0": "obsidian", "3 2 1": "obsidian" },
  "one block": { "2 1 0": "obsidian" }, "slabs": { "3 1 -1": "deepslate_tile_slab", "3 1 0": "deepslate_tile_slab", "3 1 1": "deepslate_tile_slab" },
  "fence and pane": { "3 1 0": "nether_brick_fence", "3 2 0": "iron_bars" }, "water": { "3 1 0": "water", "3 0 0": "obsidian" },
  "stone that breaks": { "3 1 0": "dirt", "3 1 1": "dirt", "3 2 0": "dirt" },
}

for (const [name, blocks] of Object.entries(WALLS)) {
  test(`explosion: hurts and throws whom it sees (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("bedrock", { size: 15 })
    await scene.place(blocks)
    for (const [kind, pos, data] of [
      ["cow", "4.5 1 0.5", "{NoAI:1b}"], ["chicken", "5.2 1 1.4", "{NoAI:1b}"], ["cow", "0.6 1 4.3", "{NoAI:1b}"], ["cow", "-6.5 1 0.5", "{NoAI:1b}"], ["cow", "0.5 1 -7.6", "{NoAI:1b}"],
      ["item", "4.1 1 -0.6", '{Item:{id:"netherite_ingot",count:3}}'], ["item", "-4.1 1 -0.6", '{Item:{id:"nether_star",count:3}}'], ["item", "-6.9 1 -2.6", '{Item:{id:"stone",count:3}}'],
      ["experience_orb", "4.3 1 1.7", "{Value:7}"], ["experience_orb", "-5 1 4", "{Value:7}"], ["tnt", "5.5 1.5 0.5", "{fuse:80}"], ["tnt", "0.5 1 0.5", "{fuse:80}"], ["falling_block", "3.5 4 0.5", "{Time:1}"],
    ] as const) await scene.spawn(kind, pos, data, { seed: "1" })
    await player.command("gamerule mob_drops false")
    await begin(player, server)
    await scene.spawn("tnt", CENTER, "{fuse:1}")
    for (let tick = 0; tick < 3; tick++) {
      await step(1)
      check("who is there", await all(server, { items: true }))
    }
  })
}

const many = (count: number, data: (n: number) => string) => Array.from({ length: count }, (_, n) => data(n))
const GROUPS: Record<string, string[]> = {
  "two in one place": many(2, () => "0.5 1 0.5 {fuse:10}"),
  "three in a row": ["0.5 1 0.5 {fuse:1}", "1.5 1 0.5 {fuse:1}", "2.5 1 0.5 {fuse:2}"],
  "the later one first": ["0.5 1 0.5 {fuse:2}", "1.5 1 0.5 {fuse:1}", "0.5 2 1.5 {fuse:3}"],
  "forty in one place": many(40, (n) => `0.5 1 0.5 {fuse:${3 + (n % 3)}}`),
  "flying": many(6, (n) => `${n / 7} ${3 + n / 5} 0.5 {fuse:5,Motion:[${n / 10}d,0.3d,-0.2d]}`),
}

for (const [name, tnt] of Object.entries(GROUPS)) for (const wet of [false, true]) {
  test(`explosion: many tnt (${name}${wet ? ", in water" : ""})`, { timeout: 60_000 }, async (context) => {
    const { scene, player, server, step, check } = context
    await scene.floor("stone", { size: 15 })
    if (wet) await scene.place(around(2, 1, 4, "water"))
    await scene.spawn("tnt", "4.5 1 0.5", "{fuse:60}")
    await begin(player, server)
    for (const one of tnt) {
      const [x, y, z, data] = one.split(" ")
      await scene.spawn("tnt", `${x} ${y} ${z}`, data!)
    }
    for (let tick = 0; tick < 12; tick++) {
      await step(1)
      check("who is there", await all(server))
    }
    check("the next draw", await probe(context))
  })
}

const LEVER = "lever[face=floor]"
const MACHINES: Record<string, { blocks: Record<string, string>; rule?: string }> = {
  "a row of tnt": { blocks: { "2 1 0": "tnt", "3 1 0": "tnt", "3 1 1": "tnt", "2 2 0": "tnt", "0 1 3": "tnt[unstable=true]" } },
  "a row of tnt, rule off": { blocks: { "2 1 0": "tnt", "3 1 0": "tnt", "3 1 1": "tnt" }, rule: "tnt_explodes false" },
  "observers, levers and redstone": { blocks: { "2 1 0": "tnt", "2 1 1": "observer[facing=east]", "3 1 1": "dirt", "1 1 1": "tnt", "-2 1 0": LEVER, "-2 1 2": "redstone_block", "-3 1 3": "dirt", "-2 1 -2": "redstone_torch" } },
  "what hangs on something": {
    blocks: { "2 1 0": "dirt", "3 1 0": "wall_torch[facing=east]", "2 2 0": "torch", "-2 1 0": "oak_door[half=lower]", "-2 2 0": "oak_door[half=upper]", "0 1 3": "red_bed[part=foot,facing=east]", "1 1 3": "red_bed[part=head,facing=east]", "0 1 -3": "rail", "2 1 -2": "sugar_cane" },
  },
  "sand above": { blocks: { "2 1 0": "dirt", "2 2 0": "sand", "2 3 0": "sand", "2 4 0": "gravel" } },
}

for (const [name, { blocks, rule }] of Object.entries(MACHINES)) {
  test(`explosion: reaches ${name}`, { timeout: 60_000 }, async (context) => {
    const { scene, player, server, step, check } = context
    await scene.floor("stone", { size: 11 })
    await scene.place(blocks)
    await player.command("gamerule block_drops true")
    await player.command("gamerule mob_drops false")
    if (rule) await player.command(`gamerule ${rule}`)
    await step(3)
    await begin(player, server)
    await scene.spawn("tnt", CENTER, "{fuse:1}")
    for (let tick = 0; tick < 34; tick++) {
      await step(1)
      check("who is there", await all(server))
    }
    check("the next draw", await probe(context))
  })
}

/** The UUID that a server without accounts gives to the player of the tests. */
const TESTER = "[I;-204305232,1915042993,-1158992467,-759264850]"

for (const rule of ["block_drops true", "tnt_explosion_drop_decay true", "block_drops false"]) for (const owner of ["nobody", "a player"]) {
  test(`explosion: leaves drops (${rule}, lit by ${owner})`, { timeout: 60_000 }, async (context) => {
    const { scene, player, server, step, check } = context
    await scene.place({ ...around(3, 0, 0, "cobblestone"), ...around(3, -1, -1, "grass_block"), "2 1 0": "chest", "-2 1 0": "diamond_ore", "-2 1 1": "coal_ore", "0 1 2": "spawner", "0 1 -2": "oak_leaves", "1 1 -2": "gravel", "2 1 -2": "glowstone", "2 1 2": "shulker_box", "1 1 2": "barrel" })
    await player.command("item replace block 3 65 1 container.4 with diamond_sword[damage=5]")
    await player.command("item replace block 3 65 1 container.5 with apple 40")
    await player.command("item replace block 3 65 3 container.5 with apple 40")
    await player.command("gamerule block_drops true")
    await player.command(`gamerule ${rule}`)
    for (const table of ["gravel", "oak_leaves", "coal_ore", "diamond_ore", "glowstone", "chest", "barrel", "shulker_box", "cobblestone", "grass_block"]) await player.command(`random reset minecraft:blocks/${table} 42`)
    await step(1)
    await begin(player, server)
    await scene.spawn("tnt", CENTER, `{fuse:1${owner === "nobody" ? "" : `,owner:${TESTER}`}}`)
    await step(1)
    check("what lies around", await all(server))
    check("the next draw", await probe(context))
  })
}

const PLAYERS: Record<string, { mode?: string; difficulty?: string; gear?: string[]; at?: string; later?: string }> = {
  "easy": { difficulty: "easy" }, "normal": {}, "hard, far away": { difficulty: "hard", at: "6.5 1 0.5" }, "peaceful": { difficulty: "peaceful" },
  "in creative": { mode: "creative" }, "a spectator": { mode: "spectator" }, "out of reach": { at: "8.6 1 0.5" },
  "blast protection 4": { gear: ["chest diamond_chestplate[enchantments={blast_protection:4}]"] },
  "blast protection 16": { gear: ["head", "chest", "legs", "feet"].map((slot, n) => `${slot} diamond_${["helmet", "chestplate", "leggings", "boots"][n]}[enchantments={blast_protection:4}]`) },
}

for (const [name, { mode, difficulty, gear, at }] of Object.entries(PLAYERS)) {
  test(`explosion: a player stands beside it (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("bedrock", { size: 21 })
    await player.command(`difficulty ${difficulty ?? "normal"}`)
    await player.moveTo(at ?? "4.5 1 0.5", { ground: true })
    await player.command(`gamemode ${mode ?? "survival"}`)
    await step(1)
    for (const one of gear ?? []) await player.command(`item replace entity @s armor.${one.replace(" ", " with ")}`)
    await player.command("gamerule natural_health_regeneration false")
    await step(1)
    await scene.spawn("tnt", CENTER, "{fuse:1}")
    await step(2)
    check("health", player.health)
    check("what he learns", { entities: player.saw("entity").filter(({ tick }) => tick >= 3), sounds: player.saw("sound"), inventory: player.inventory, messages: player.messageKeys() })
  })
}
