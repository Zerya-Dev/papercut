import { test, type Context, type Player } from "mpt"

const there = { dimensions: true }

const inside = async (context: Context, type: string | undefined, dimension: string) =>
  (await context.server.entities(type, { in: dimension })).map(({ type, pos, velocity, yaw, pitch }) => ({ type, pos, velocity, yaw, pitch }))

async function solid(context: Context, from: [number, number, number], to: [number, number, number], dimension: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {}
  for (let y = from[1]; y <= to[1]; y++) {
    for (let z = from[2]; z <= to[2]; z++) {
      for (let x = from[0]; x <= to[0]; x++) {
        const state = await context.server.block(`${x} ${y} ${z}`, { in: dimension })
        if (!state.endsWith("air")) found[`${x} ${y} ${z}`] = state
      }
    }
  }
  return found
}

async function hold(context: Context, player: Player, dimension = "the_end"): Promise<void> {
  await player.command(`execute in ${dimension} run forceload add -16 -16 16 16`)
  if (dimension === "the_end") await player.command("execute in the_end run forceload add 90 -10 110 10")
  await context.step(20)
}

/** Twelve frames around "1 0 1" to "3 0 3", each looking inwards. */
function frames(eyes = true): Record<string, string> {
  const blocks: Record<string, string> = {}
  for (let i = 1; i <= 3; i++) {
    blocks[`${i} 0 0`] = `end_portal_frame[facing=south,eye=${eyes}]`
    blocks[`${i} 0 4`] = `end_portal_frame[facing=north,eye=${eyes}]`
    blocks[`0 0 ${i}`] = `end_portal_frame[facing=east,eye=${eyes}]`
    blocks[`4 0 ${i}`] = `end_portal_frame[facing=west,eye=${eyes}]`
  }
  return blocks
}

const middle = async (context: Context, dimension = "overworld"): Promise<string[]> => {
  const states: string[] = []
  for (let z = 1; z <= 3; z++) for (let x = 1; x <= 3; x++) states.push(await context.server.block(`${x} 0 ${z}`, { in: dimension }))
  return states
}

const platform: Record<string, string> = { "-1 1 -1": "end_portal" }
const stone = '{Item:{id:"minecraft:stone",count:1},PickupDelay:32767}'

test("end: the twelfth eye opens the portal", there, async (context) => {
  const { scene, server, player, step, check } = context
  await scene.floor("stone", { size: 4, y: -1 })
  const blocks = frames()
  blocks["2 0 4"] = "end_portal_frame[facing=north,eye=false]"
  blocks["2 0 2"] = "stone"
  blocks["1 0 1"] = "torch"
  await scene.place(blocks)
  await player.command("gamemode survival")
  await player.command("tp @s 2.5 64 7.5 180 20")
  await player.command("give @s ender_eye 3")
  await step(10)
  check("before", await middle(context))
  await player.use("2 0 4", { face: "up" })
  await step(1)
  check("after", await middle(context))
  check("frame", await server.block("2 0 4"))
  await step(3)
  check("eyes left", player.inventory)
  check("effects", player.saw("effect"))
  check("items", await server.entities("item"))
  await player.use("2 0 4", { face: "up" })
  await step(3)
  check("a filled frame", [await server.block("2 0 4"), player.inventory])
})

test("end: a player who steps into the portal stands on a new platform, looking west", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place({ "0 0 0": "end_portal" })
  await hold(context, player)
  await player.command("gamemode survival")
  await player.command("tp @s 1.5 64 3.5 30 10")
  await step(10)
  await player.command("tp @s 1.5 64.5 1.5 30 10")
  await step(1)
  check("after one tick", player.dimension())
  await step(10)
  for (const what of ["Pos", "Rotation", "Motion", "PortalCooldown"]) await player.command(`data get entity @s ${what}`)
  await step(3)
  check("answers", player.messages())
  check("passing", player.saw("dimension"))
  check("seen", player.saw("sound", "effect"))
  check("platform", await solid(context, [96, -18, -4], [102, -11, 2], "the_end"))
  check("health", player.health)
})

test("end: what else falls into the portal keeps its speed and lands on the platform, which is made anew", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.place({ "0 0 0": "end_portal", "3 0 0": "end_portal" })
  await hold(context, player)
  await player.command("tp @s 1.5 66 8.5")
  await player.command("execute in the_end run fill 99 49 -1 101 49 1 stone")
  await player.command("execute in the_end run setblock 98 48 0 stone")
  await step(5)
  await scene.spawn("item", "0.4 1.2 0.6", stone, { seed: "1" })
  await scene.spawn("armor_stand", "3.5 1.5 0.5", "{Rotation:[70f,5f],Motion:[0.02d,0d,0.01d]}", { seed: "2" })
  for (let tick = 1; tick <= 8; tick++) {
    await step()
    check(`tick ${tick}`, { here: await inside(context, undefined, "overworld"), there: await inside(context, undefined, "the_end") })
  }
  check("platform", await solid(context, [96, -18, -4], [102, -11, 2], "the_end"))
})

test("end: the way back shows the credits once, and the player is nowhere until they respawn", { dimensions: true, room: "large" }, async (context) => {
  const { scene, server, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(platform, { in: "the_end" })
  await scene.place({ "0 0 0": "end_portal" })
  await hold(context, player)
  await player.command("gamemode survival")
  await player.command("give @s diamond 5")
  await player.command("experience add @s 7 levels")
  await player.command("effect give @s resistance 1000 1")
  await player.command("tp @s 1.5 64.5 1.5")
  await step(10)
  await player.command("damage @s 8 generic")
  await step(10)
  await player.command("execute in the_end run tp @s 0.5 65.5 0.5")
  await step(10)
  check("credits", player.saw("credits"))
  check("nowhere", { dimension: player.dimension(), players: [(await server.entities("player")).length, (await server.entities("player", { in: "the_end" })).length] })
  await player.respawn()
  await step(10)
  await player.command("data get entity @s Pos")
  await step(3)
  check("home", { dimension: player.dimension(), inventory: player.inventory, health: player.health, messages: player.messages().slice(-1) })
  check("passing", player.saw("dimension"))
  await player.command("tp @s 1.5 64.5 1.5")
  await step(20)
  check("out again", player.dimension())
  await player.command("execute in the_end run tp @s 0.5 65.5 0.5")
  await step(10)
  await player.command("data get entity @s Pos")
  await step(3)
  check("no second time", { credits: player.saw("credits").length, dimension: player.dimension(), pos: player.messages().slice(-1) })
  check("passing again", player.saw("dimension"))
})

test("end: items and mobs go back to the world spawn without any credits", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place(platform, { in: "the_end" })
  await hold(context, player)
  await player.command("setworldspawn 2 64 2 45 0")
  await player.command("tp @s 1.5 66 8.5")
  await step(5)
  await player.command("execute in the_end run summon item 0.5 65.5 0.5 {Item:{id:\"minecraft:stone\",count:1},PickupDelay:32767}")
  await player.command("execute in the_end run summon pig 0.5 65.5 0.5 {NoAI:1b,NoGravity:1b,Rotation:[10f,20f]}")
  await step(10)
  check("here", await inside(context, undefined, "overworld"))
})

test("end: an ender pearl that falls into the portal takes its owner along", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place({ "0 0 -2": "end_portal" })
  await hold(context, player)
  await player.command("difficulty peaceful")
  await player.command("gamemode survival")
  await player.command("tp @s 1.5 64 2.5 180 0")
  await player.command("give @s ender_pearl 2")
  await step(10)
  await player.command("tp @s 1.5 70 -0.5 180 90")
  await step(1)
  await player.useAhead(1)
  await step(1)
  await player.command("tp @s 1.5 64 2.5 180 0")
  for (let tick = 0; tick < 40; tick++) await step()
  check("dimension", player.dimension())
  check("health", player.health)
  await player.command("data get entity @s Pos")
  await step(2)
  check("answers", player.messages().slice(-1))
  check("passing", player.saw("dimension"))
  check("seen", player.saw("health"))
})

test("end: what has died in the end comes back at the world spawn", there, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.place({ "0 -1 0": "end_stone" }, { in: "the_end" })
  await hold(context, player)
  await player.command("gamemode survival")
  await player.command("tp @s 1.5 64 1.5")
  await step(10)
  await player.command("execute in the_end run tp @s 1.5 64 1.5")
  await step(10)
  await player.command("kill @s")
  await step(3)
  await player.command("kill @s")
  await step(3)
  await player.respawn()
  await step(10)
  check("home", { dimension: player.dimension(), credits: player.saw("credits").length })
})
