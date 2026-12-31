import { test, type Context, type Player } from "mpt"

type Step = Context["step"]
type Server = Context["server"]

/** Every digit, tick by tick. */
async function trace(server: Server, step: Step, ticks: number) {
  const seen = []
  for (let tick = 0; tick < ticks; tick++) {
    await step(1)
    for (const { pos, velocity, ground, fall, age } of await server.entities("tnt")) seen.push({ tick, pos, velocity, ground, fall, age })
  }
  return seen
}

/** The next draws of the world are the same in every run. */
const seedWorld = (server: Server) => server.spawnInChunk([0, 0], "monster", { seed: "42", times: 1 })

const heard = (player: Player) => ({
  tnt: player.saw("entity").filter(({ entity }) => entity.startsWith("tnt")),
  sounds: player.saw("sound"),
  messages: player.messageKeys(),
})

const GROUNDS: Record<string, Record<string, string>> = {
  stone: { "2 0 0": "stone", "3 0 0": "stone" }, slime: { "2 0 0": "slime_block", "3 0 0": "slime_block" },
  honey: { "2 0 0": "honey_block", "3 0 0": "honey_block" }, ice: { "2 0 0": "blue_ice", "3 0 0": "blue_ice" },
  "soul sand": { "2 0 0": "soul_sand", "3 0 0": "soul_sand" }, cobweb: { "2 0 0": "stone", "2 1 0": "cobweb" },
  "powder snow": { "2 0 0": "powder_snow", "2 -1 0": "stone" }, lava: { "2 -1 0": "stone", "2 0 0": "lava", "1 0 0": "stone", "3 0 0": "stone", "3 1 0": "stone", "2 0 1": "stone", "2 0 -1": "stone" },
  "soul fire": { "2 0 0": "soul_soil", "2 1 0": "soul_fire", "3 0 0": "stone" }, "edge of a slab": { "2 0 0": "stone", "3 0 0": "stone", "3 1 0": "stone_slab" },
  "still water": { "2 0 0": "stone", "1 1 0": "stone", "3 1 0": "stone", "2 1 1": "stone", "2 1 -1": "stone", "2 1 0": "water" },
  "side of honey": { "2 0 0": "stone", "3 0 0": "honey_block", "3 1 0": "honey_block", "3 2 0": "honey_block" },
}

for (const [name, blocks] of Object.entries(GROUNDS)) {
  test(`tnt: falls, slides and lies (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.place({ "0 0 0": "stone", ...blocks })
    await scene.spawn("tnt", "2.3 3 0.5", "{Motion:[0.05d,0.1d,0.01d],fuse:70}")
    await player.command("gamemode spectator")
    await seedWorld(server)
    check("the entity", await trace(server, step, 60))
    check("what a player learns", heard(player))
  })
}

test("tnt: falls onto powder snow from high up", async ({ scene, server, step, check }) => {
  await scene.place({ "2 0 0": "powder_snow", "2 -1 0": "stone" })
  await scene.spawn("tnt", "2.5 6 0.5", "{fuse:80}")
  check("the entity", await trace(server, step, 40))
})

test("tnt: falls fast along honey", async ({ scene, player, server, step, check }) => {
  await scene.place({ "0 0 0": "stone", "3 0 0": "honey_block", "3 1 0": "honey_block", "3 2 0": "honey_block" })
  await scene.spawn("tnt", "2.5725 7 0.5", "{Motion:[0.05d,0d,0.03d],fuse:80}")
  await player.command("gamemode spectator")
  await seedWorld(server)
  check("the entity", await trace(server, step, 40))
  check("what a player learns", heard(player))
})

test("tnt: flowing water carries it", async ({ scene, player, server, step, check }) => {
  const blocks: Record<string, string> = {}
  for (let x = 0; x < 7; x++) for (const [y, z] of [[0, 0], [1, 1], [1, -1]]) blocks[`${x} ${y} ${z}`] = "stone"
  await scene.place({ ...blocks, "0 1 0": "water" })
  await player.command("setblock 2 65 1 water")
  await step(40)
  await scene.spawn("tnt", "2.5 1.5 0.5", "{fuse:80}")
  check("the entity", await trace(server, step, 60))
})

for (const drag of [true, false]) test(`tnt: in bubbles (${drag ? "down" : "up"})`, async ({ scene, server, step, check }) => {
  const blocks: Record<string, string> = { "2 0 0": drag ? "magma_block" : "soul_sand" }
  for (let y = 1; y < 6; y++) {
    for (const at of [`1 ${y} 0`, `3 ${y} 0`, `2 ${y} 1`, `2 ${y} -1`]) blocks[at] = "glass"
    blocks[`2 ${y} 0`] = `bubble_column[drag=${drag}]`
  }
  await scene.place(blocks)
  await scene.spawn("tnt", "2.5 3 0.5", "{fuse:80}")
  check("the entity", await trace(server, step, 60))
})

const LEVER = "lever[face=floor]"

for (const block of ["stone", "slime_block", "honey_block"]) {
  for (const [way, at] of [["up", "2.5 3 0.5"], ["over it", "3.5 2 0.5"], ["ahead", "4.5 1 0.5"]]) {
    test(`piston: moves tnt (${block}, ${way})`, async ({ scene, player, server, step, check }) => {
      const floor = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((x) => [`${x} 0 0`, "stone"]))
      if (way === "up") await scene.place({ ...floor, "1 1 0": LEVER, "2 1 0": "piston[facing=up]", "2 2 0": block })
      else await scene.place({ ...floor, "1 1 0": LEVER, "2 1 0": "piston[facing=east]", "3 1 0": block })
      await scene.spawn("tnt", at!, "{fuse:80}")
      await player.command("gamemode spectator")
      await step(5)
      await seedWorld(server)
      await player.command("setblock 2 65 1 lever[face=floor,powered=true]")
      check("the entity", await trace(server, step, 30))
      check("what a player learns", heard(player))
    })
  }
}

for (const [name, more, spots] of [
  ["it stands on it", {}, ["2.55 1.9375 0.5", "3.45 1.9375 0.5", "2.45 1.9375 0.5", "3.95 1.9375 0.5", "4.05 1.9375 0.5"]],
  ["it falls onto it", {}, ["3.5 2 0.5", "3.5 2.3 0.5", "3.5 2.5 0.5"]],
  ["it stands higher", { "3 2 1": "oak_slab", "3 3 1": "stone" }, ["3.5 2.5 1.2", "3.5 2.5 0.9", "3.5 4 1.2"]],
  ["half on a path", { "3 1 1": "dirt_path", "3 0 1": "stone" }, ["3.5 1.9375 0.9", "3.5 1.9375 0.97", "3.5 1.9375 1.1", "3.5 1.9375 1.4", "3.5 1.9375 1.47"]],
  ["on two of them", { "3 1 1": "honey_block", "3 1 2": "stone" }, ["3.5 1.9375 0.6", "3.5 1.9375 1", "3.5 1.9375 1.3", "3.5 2 1.8"]],
  ["over the edges", {}, ["4.2 1.9375 0.5", "4.4 1.9375 0.5", "3.5 1.9375 -0.3", "3.5 1.9375 1.2"]],
  ["something is in the way", { "4 2 0": "stone" }, ["3.5 1.9375 0.5"]],
] as [string, Record<string, string>, string[]][]) {
  test(`piston: honey carries tnt (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.place({ "1 0 0": "stone", "1 1 0": LEVER, "2 1 0": "piston[facing=east]", "3 1 0": "honey_block", ...more })
    for (const spot of spots) await scene.spawn("tnt", spot, "{fuse:80}")
    await step(name === "it falls onto it" ? 1 : 3)
    await player.use("1 1 0")
    check("the entities", await trace(server, step, 8))
  })
}

const BESIDE = { "2 0 0": "stone", "2 1 0": "tnt" }
const UNSTABLE = { "2 0 0": "stone", "2 1 0": "tnt[unstable=true]" }
/** A lever at 0 1 0 fires what is in the dispenser at 1 1 0 to the east. */
const DISPENSER = { "0 0 0": "stone", "0 1 0": LEVER, "1 1 0": "dispenser[facing=east]" }

interface Way { blocks: Record<string, string>; light: (player: Player) => Promise<void>; later?: boolean; mode?: string; gives?: [string, string] }

const clicks = async (player: Player) => player.use("2 1 0")
const pulls = async (player: Player) => player.command("setblock 1 65 1 lever[face=floor,powered=true]")
const breaks = async (player: Player) => player.break("2 1 0", "start")

const WAYS: Record<string, Way> = {
  lever: { blocks: { ...BESIDE, "1 0 0": "stone", "1 1 0": LEVER }, light: async (player) => player.use("1 1 0") },
  "placed beside a redstone block": { blocks: { "2 0 0": "redstone_block" }, gives: ["hotbar.0", "tnt"], light: async (player) => player.use("2 0 0") },
  "piston sets it down": {
    blocks: { "0 0 0": "stone", "0 1 0": LEVER, "1 1 0": "piston[facing=east]", "2 1 0": "tnt", "3 0 0": "redstone_block" }, light: pulls, later: true,
  },
  "flint and steel": { blocks: BESIDE, gives: ["hotbar.0", "flint_and_steel"], mode: "survival", light: clicks },
  "flint and steel in creative": { blocks: BESIDE, gives: ["hotbar.0", "flint_and_steel"], light: clicks },
  "flint and steel while sneaking": {
    blocks: BESIDE, gives: ["hotbar.0", "flint_and_steel"], light: async (player) => { await player.sneak(true); await player.use("2 1 0") },
  },
  "fire charge": { blocks: BESIDE, gives: ["hotbar.0", "fire_charge 2"], mode: "survival", light: clicks },
  "flint and steel in adventure": { blocks: BESIDE, gives: ["hotbar.0", "flint_and_steel"], mode: "adventure", light: clicks },
  "dispenser with flint and steel": { blocks: { ...BESIDE, ...DISPENSER }, gives: ["container.0", "flint_and_steel"], light: pulls, later: true },
  "dispenser with tnt": { blocks: { "2 0 0": "stone", ...DISPENSER }, gives: ["container.0", "tnt 3"], light: pulls, later: true },
  "dispenser with tnt into a stone": { blocks: { "2 1 0": "stone", ...DISPENSER }, gives: ["container.0", "tnt 3"], light: pulls, later: true },
  "broken by hand, unstable": { blocks: UNSTABLE, mode: "survival", light: breaks },
  "broken in creative, unstable": { blocks: UNSTABLE, light: breaks },
}

for (const [name, { blocks, light, later, mode, gives }] of Object.entries(WAYS)) for (const explodes of [true, false]) {
  test(`tnt: is lit (${name}${explodes ? "" : ", rule off"})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 9 })
    await scene.place(blocks)
    if (!explodes) await player.command("gamerule tnt_explodes false")
    if (gives) await player.command(`item replace ${gives[0].startsWith("hotbar") ? "entity @s" : "block 2 65 1"} ${gives[0]} with ${gives[1]}`)
    await player.moveTo("0.5 1 1.5", { ground: true })
    if (mode) await player.command(`gamemode ${mode}`)
    // Nobody is there for whom vanilla would look for places to spawn, which draws from the same source.
    if (later) await player.command("gamemode spectator")
    await step(1)
    if (later) await seedWorld(server)
    await light(player)
    if (!later) await seedWorld(server)
    check("the entity", await trace(server, step, 16))
    const { inventory } = player
    check("what a player learns", { ...heard(player), effects: player.saw("effect"), inventory })
    check("the block", [player.block("2 1 0"), player.block("3 1 0")])
  })
}

for (const fuse of [0, 1, 80]) test(`tnt: ends (fuse ${fuse}, tnt_explodes off)`, async ({ scene, player, server, step, check }) => {
  await scene.place({ "2 0 0": "stone" })
  await player.command("gamerule tnt_explodes false")
  await scene.spawn("tnt", "2.5 1 0.5", `{fuse:${fuse}}`)
  check("the entity", (await trace(server, step, 85)).length)
  check("what a player learns", heard(player))
})

test("tnt: no block fits into it", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.hold("stone")
  for (const [place, z] of [["2 0 0", 0.5], ["3 0 0", 0.5], ["2 0 2", 1.52]] as const) await scene.spawn("tnt", `${place.split(" ")[0]}.5 1 ${z}`)
  await step(1)
  for (const pos of ["2 0 0", "3 0 0", "2 0 2", "2 0 1", "3 0 1"]) await player.use(pos, { face: "up" })
  await step(1)
  check("blocks", ["2 1 0", "3 1 0", "2 1 2", "2 1 1", "3 1 1"].map((pos) => player.block(pos)))
})
