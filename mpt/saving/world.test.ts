import { setTimeout as sleep } from "node:timers/promises"
import { type Context, test } from "mpt"
import { changesBetween, linesOf, SavedWorld } from "mpt/saved"

/** What the player is told about each command. */
async function answers({ player, step }: Context, commands: string[]): Promise<Record<string, string[]>> {
  const told: Record<string, string[]> = {}
  for (const command of commands) {
    const before = player.messageKeys().length
    await player.command(command)
    await step(1)
    told[command] = player.messageKeys().slice(before)
  }
  return told
}

/** Asks after each start, so that a chain of three servers is asked in each of them. */
async function twice(context: Context, ask: () => Promise<unknown>): Promise<void> {
  for (const time of ["first", "second"]) {
    await context.server.restart()
    await context.player.join()
    context.check(`after the ${time} restart`, await ask())
  }
}

const RULES = ["advance_time", "block_drops", "keep_inventory", "mob_drops", "natural_health_regeneration", "random_tick_speed", "respawn_radius", "spawn_mobs"]

test("world: keeps time, difficulty and rules", async (context) => {
  await answers(context, ["time set 61234", "difficulty hard", "gamerule keep_inventory true", "gamerule respawn_radius 3", "gamerule random_tick_speed 0"])
  await twice(context, () => answers(context, ["time query time", "time query day", "difficulty", ...RULES.map((rule) => `gamerule ${rule}`)]))
})

test("world: time goes on after a restart", async (context) => {
  await answers(context, ["time set 23990", "gamerule advance_time true"])
  await context.step(20)
  await twice(context, async () => {
    await context.step(20)
    return answers(context, ["time query time", "time query day", "time query gametime"])
  })
})

test("world: keeps its seed", { seed: "-81985529216486896" }, async (context) => {
  context.check("before", await answers(context, ["seed"]))
  await twice(context, () => answers(context, ["seed"]))
})

// New players of MPT always begin at the same place, so only the file can tell.
test("world: keeps its spawn", async ({ player, server, step, check }) => {
  await player.command("setworldspawn 20 65 -29 90 5")
  await step(1)
  for (const time of ["first", "second"]) {
    await server.stop()
    const level = new SavedWorld(server.world).read("level.dat")
    check(`before the ${time} start`, Object.fromEntries(linesOf(level).filter(([path]) => path.startsWith("Data.spawn."))))
    await server.start()
  }
})

/** Block entities and blocks with a wait, in a few chunks around the player. */
const FILLED = {
  "0 0 0": "stone", "1 0 0": "chest[facing=north]", "3 0 0": "barrel[facing=up]", "-20 0 -20": "chest[facing=east]", "5 0 5": "oak_sign[rotation=3]",
  "0 1 0": "lever[face=floor,powered=true]", "0 0 1": "redstone_lamp[lit=true]", "6 0 0": "hopper[facing=down]", "8 0 0": "furnace[facing=north]",
  "-18 0 3": "campfire[lit=true]", "17 -100 17": "deepslate", "4 100 -30": "glass",
}

/** What a server may write anew although nothing happened. */
const CHANGES_BY_ITSELF = [
  /^level\.dat Data\.(LastPlayed|Time|ServerBrands|WasModded)/,
  / LastUpdate$/,
  / InhabitedTime$/,
  /^data\/minecraft\/world_clocks\.dat data\..*total_ticks$/,
]

/** One test for each kind of file, so that a server can pass them one after the other. */
for (const [name, files] of Object.entries({
  "state of the world": /^(level\.dat|data\/)/,
  chunks: /^region\//,
  entities: /^entities\//,
  players: /^players\//,
})) {
  test(`world: loaded and saved again without a change (${name})`, { timeout: 60_000 }, async (context) => {
    const { scene, player, server, step, check } = context
    await scene.place(FILLED)
    await scene.floor("stone", { size: 5, y: -1 })
    await scene.spawn("cow", "2.5 0 2.5", '{NoAI:1b,Age:-500,CustomName:"Bessie",Tags:["a","b"]}')
    await scene.spawn("armor_stand", "-1.5 0 2.5", "{NoGravity:1b,ShowArms:1b,equipment:{head:{id:diamond_helmet,components:{damage:7}}}}")
    await scene.spawn("item", "-0.5 0 -1.5", '{Item:{id:diamond_sword,components:{damage:3,custom_name:"Blade",enchantments:{sharpness:2}}},PickupDelay:32767,Age:-32768}')
    await scene.spawn("pig", "2.5 0 -1.5", "{NoAI:1b,Passengers:[{id:chicken,NoAI:1b}]}")
    await player.give("diamond_pickaxe[damage=9,enchantments={efficiency:3},lore=[a,b]]")
    await player.give("bread", 12, { slot: "inventory.5" })
    await player.give("elytra", 1, { slot: "armor.chest" })
    const chest = await player.open("1 0 0")
    await chest.put("bread", 5)
    await chest.close()
    await player.moveTo("0.5 2 0.5", { yaw: 30, pitch: 10 })
    await step(3)
    await server.stop()
    const world = new SavedWorld(server.world)
    const before = world.values(files)
    check("has values", before.size > 10)
    for (const time of ["first", "second"]) {
      await server.start()
      await step(1)
      await server.stop()
      check(`changed by the ${time} restart`, changesBetween(before, world.values(files), CHANGES_BY_ITSELF))
    }
  })
}

test("world: a block is saved by the clock before the server is killed", { timeout: 300_000 }, async ({ scene, player, server, step, check }) => {
  await scene.place({ "0 0 0": "stone" })
  await player.command("save-on")
  await player.hold("gold_block")
  await player.use("0 0 0", { face: "up" })
  await step(1)
  const world = new SavedWorld(server.world)
  const isSaved = () => {
    try {
      return world.block(1, 65, 1) === "gold_block"
    } catch {
      // The server is in the middle of writing it.
      return false
    }
  }
  while (!isSaved()) {
    await sleep(1_000)
    await step(20)
  }
  await server.stop({ kill: true })
  await server.start()
  await player.join()
  check("blocks", [player.block("0 0 0"), player.block("0 1 0")])
})
