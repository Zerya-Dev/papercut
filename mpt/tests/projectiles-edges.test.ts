import { test } from "mpt"
import { others, watch, court, launch, watchBlock } from "./data/projectiles.ts"

test("entity: a burning arrow onto tnt without mob griefing", async (context) => {
  await court(context, { "0 1 0": "tnt" })
  await context.player.command("gamerule mob_griefing false")
  await launch(context, "arrow", "0.5 2.5 0.5", "0d,-0.6d,0d", ",Fire:2000s")
  await watchBlock(context, 6)
})

test("entity: a very fast arrow into a wall", async (context) => {
  await court(context, { "0 1 6": "stone", "0 2 6": "stone" })
  await launch(context, "arrow", "0.5 2 0.5", "0d,0d,9.5d")
  await watch(context, 6)
})

test("entity: an arrow that does not move", async (context) => {
  await court(context)
  await launch(context, "arrow", "0.5 3 0.5", "0d,0d,0d")
  await watch(context, 20)
})

test("entity: an arrow and a snowball into one cow at once", async (context) => {
  await court(context)
  await context.scene.spawn("cow", "0.5 1 3.5", "{NoAI:1b}", { seed: "101" })
  await launch(context, "arrow", "0.3 2 1.5", "0d,0.05d,1.2d")
  await launch(context, "snowball", "0.7 2 1.5", "0d,0.05d,1.2d", "", "8")
  await watch(context, 6)
})

test("entity: a dispenser with a cow in front of it", async (context) => {
  await court(context, { "0 1 0": "dispenser[facing=east]" })
  await context.scene.spawn("cow", "1.6 1 0.5", "{NoAI:1b}", { seed: "101" })
  await context.player.command("item replace block 1 65 1 container.0 with arrow 3")
  await context.player.command("setblock 0 65 1 redstone_block")
  await watch(context, 12)
})

for (const gamemode of ["survival"]) {
  test(`player: is hit by an arrow (${gamemode})`, async (context) => {
    const { player, step, check } = context
    await court(context, {}, "0.5 1 3.5")
    await player.command(`gamemode ${gamemode}`)
    await step()
    await launch(context, "arrow", "0.5 2 0.5", "0d,0.05d,1.2d")
    for (let tick = 1; tick <= 8; tick++) {
      await step(1)
      check(`tick ${tick}`, { health: player.health, entities: await others(context.server) })
    }
  })
}

test("entity: a piston into a stuck arrow", async (context) => {
  await court(context, { "0 1 0": "stone", "-2 2 0": "piston[facing=east]", "-1 2 0": "stone" })
  await launch(context, "arrow", "0.5 2.5 0.5", "0d,-0.6d,0d")
  await watch(context, 6)
  await context.player.command("setblock -2 66 1 redstone_block")
  await watch(context, 10, "after")
})

test("entity: rain puts out a burning arrow", async (context) => {
  await court(context)
  await context.player.command("weather rain")
  await context.step(60)
  await launch(context, "arrow", "0.5 3 0.5", "0d,0d,0.3d", ",Fire:2000s")
  for (let tick = 1; tick <= 6; tick++) {
    await context.step(1)
    await context.player.command("data get entity @e[type=arrow,limit=1] Fire")
    await context.step(1)
    context.check(`fire ${tick}`, context.player.messages().at(-1))
  }
})
