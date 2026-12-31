import { test } from "mpt"
import { seeded, others, watch, thrower, where, throwTold } from "./data/projectiles.ts"

for (const item of ["snowball", "egg"]) {
  test(`player: throws what is in the hand (${item})`, async (context) => {
    await thrower(context, item, 3)
    await context.player.useAhead(0.1)
    await watch(context, 20)
    context.check("world random", await context.server.worldRandom())
    context.check("inventory", context.player.inventory)
    context.check("told", throwTold(context))
  })
}

for (const [name, pitch] of [["ahead", 0], ["down", 60], ["up", -80]] as const) {
  test(`player: throws an ender pearl (${name})`, async (context) => {
    await thrower(context, "ender_pearl", 3, { pitch })
    await context.player.useAhead(0.1)
    for (let tick = 1; tick <= 45; tick++) {
      await context.step()
      context.check(`tick ${tick}`, { entities: await others(context.server), health: context.player.health })
    }
    await where(context, "after")
    context.check("told", throwTold(context))
  })
}

test("player: a pearl into a wall", async (context) => {
  await thrower(context, "ender_pearl", 3, { blocks: { "3 1 0": "stone", "3 2 0": "stone", "3 3 0": "stone" } })
  await context.player.useAhead(0.1)
  await watch(context, 4)
  await where(context, "after")
})

test("player: a second pearl has to wait", async (context) => {
  await thrower(context, "ender_pearl", 4, { pitch: -30 })
  for (const wait of [1, 5, 11, 1, 1, 1, 1]) {
    await context.player.useAhead(0.1)
    await context.step(wait)
    context.check(`after ${wait}`, { pearls: (await others(context.server)).length, left: context.player.inventory })
  }
})

test("player: pearls until an endermite comes", async (context) => {
  await thrower(context, "ender_pearl", 16, { survival: false, pitch: 75 })
  await context.player.command("difficulty normal")
  await context.player.command("gamerule spawn_monsters true")
  await context.player.command("gamerule spawn_mobs true")
  await context.step()
  for (let throwOf = 1; throwOf <= 90; throwOf++) {
    await context.player.useAhead(0.1)
    await context.step(22)
    context.check(`throw ${throwOf}`, (await others(context.server)).filter(({ type }) => type === "endermite" || type === "ender_pearl").map(({ type, pos }) => `${type} ${pos}`))
  }
})

for (const [name, pos, motion] of [["onto a floor", "0.5 3 0.5", "0.05d,-0.3d,0.1d"]] as const) {
  test(`entity: eggs that hatch ${name}`, async (context) => {
    await context.scene.floor("stone", { size: 17 })
    await context.scene.place({ "0 1 4": "stone", "0 2 4": "stone", "0 3 4": "stone" })
    await seeded(context)
    for (let seed = 1; seed <= 24; seed++) {
      await context.scene.spawn("egg", pos, `{Motion:[${motion}]}`, { seed: String(seed * 1000003) })
      await context.step(8)
      context.check(`egg ${seed}`, await others(context.server))
    }
  })
}

test("player: a snowball after a step", async (context) => {
  await thrower(context, "snowball", 2)
  await context.player.moveTo("0.8 1.4 0.7", { yaw: -90, pitch: 0 })
  await context.player.useAhead(0.1)
  await watch(context, 3)
})
