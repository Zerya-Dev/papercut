import { test } from "mpt"
import { SavedWorld } from "mpt/saved"
import { others, seeded, watch, yard, arrow, DOWN, savedArrow, ontoBlock } from "./data/projectiles.ts"

test("entity: an arrow loses the block it sticks in", async (context) => {
  await yard(context, { "0 1 2": "stone", "0 2 2": "stone" })
  await arrow(context, "0.5 2.5 0.5", "0d,0.05d,0.8d")
  await watch(context, 6, "flight")
  context.check("sounds", context.player.saw("sound"))
  await context.player.command("setblock 1 66 3 air")
  await watch(context, 15, "after")
})

test("entity: a block changes beside a stuck arrow", async (context) => {
  await yard(context)
  await arrow(context, "0.5 2 0.5", DOWN)
  await watch(context, 4, "flight")
  await context.player.command("setblock 1 64 1 stone_slab")
  await watch(context, 4, "slab")
  await context.player.command("setblock 1 64 1 air")
  await watch(context, 6, "air")
})

test("entity: an arrow despawns in the ground", async (context) => {
  await yard(context)
  await arrow(context, "0.5 2 0.5", DOWN, ",life:1190s")
  await watch(context, 16)
})

for (const [name, ticks, more, mode] of [["survival", 14, ",pickup:1b", "survival"], ["not allowed", 14, "", "survival"], ["creative only", 14, ",pickup:2b", "survival"]] as const) {
  test(`player: walks over a stuck arrow (${name})`, async (context) => {
    await yard(context)
    await context.player.command(`gamemode ${mode}`)
    await arrow(context, "0.5 2 0.5", DOWN, more)
    await context.step(1)
    await context.player.moveTo("0.5 1 0.5", { ground: true })
    for (let tick = 1; tick <= ticks; tick++) {
      await context.step(1)
      context.check(`tick ${tick}`, { entities: await others(context.server), inventory: context.player.inventory })
    }
    context.check("told", context.player.saw("entity").filter((probe) => probe.entity.startsWith("arrow")))
    context.check("sounds", context.player.saw("sound"))
  })
}

for (const wood of ["oak_button[face=floor]"]) {
  test(`entity: an arrow onto a button (${wood.split("_")[0]})`, async (context) => {
    await ontoBlock(context, wood, "", 45)
    await context.player.command("kill @e[type=arrow]")
    for (let tick = 1; tick <= 35; tick++) {
      await context.step(1)
      context.check(`gone ${tick}`, context.player.block("0 1 0"))
    }
  })
}

test("entity: a snowball onto a button", async (context) => {
  await yard(context, { "0 1 0": "oak_button[face=floor]" })
  await context.scene.spawn("snowball", "0.5 2.5 0.5", `{Motion:[${DOWN}]}`, { seed: "7" })
  for (let tick = 1; tick <= 5; tick++) {
    await context.step(1)
    context.check(`tick ${tick}`, { block: context.player.block("0 1 0"), entities: await others(context.server) })
  }
})

for (const [block, name] of [["tnt", "tnt"], ["campfire[lit=false]", "campfire"]] as const) {
  for (const [how, more] of [["burning", ",Fire:2000s"], ["cold", ""]] as const) {
    test(`entity: an arrow onto ${name} (${how})`, async (context) => {
      await ontoBlock(context, block, more, 8)
    })
  }
}

for (const [name, pos] of [["centre", "0.5 3 0.5"], ["edge", "0.05 3 0.5"]] as const) {
  test(`entity: an arrow onto a target (${name})`, async (context) => {
    await yard(context, { "0 1 0": "target", "1 1 0": "redstone_wire[east=side,west=side]" })
    await arrow(context, pos, DOWN)
    for (let tick = 1; tick <= 28; tick++) {
      await context.step(1)
      context.check(`tick ${tick}`, [context.player.block("0 1 0"), context.player.block("1 1 0")])
    }
  })
}

test("entity: a snowball onto a target", async (context) => {
  await yard(context, { "0 1 0": "target", "1 1 0": "redstone_wire[east=side,west=side]" })
  await context.scene.spawn("snowball", "0.3 3 0.7", `{Motion:[${DOWN}]}`, { seed: "7" })
  for (let tick = 1; tick <= 16; tick++) {
    await context.step(1)
    context.check(`tick ${tick}`, [context.player.block("0 1 0"), context.player.block("1 1 0")])
  }
})

for (const [name, block] of [["pot", "decorated_pot"], ["bell", "bell[attachment=floor,facing=north]"], ["dripleaf", "big_dripleaf"]] as const) {
  test(`entity: a snowball against a ${name}`, async (context) => {
    await yard(context, { "0 0 3": "clay", "0 1 3": block })
    await context.scene.spawn("snowball", name === "dripleaf" ? "0.5 1.9 0.5" : "0.5 1.5 0.5", "{Motion:[0d,0.05d,1d]}", { seed: "7" })
    for (let tick = 1; tick <= 6; tick++) {
      await context.step(1)
      context.check(`tick ${tick}`, { block: context.player.block("0 1 3"), entities: await others(context.server) })
    }
    context.check("sounds", context.player.saw("sound"))
  })
}

for (const projectile of ["arrow"]) {
  test(`entity: ${projectile} in flowing water`, async (context) => {
    await yard(context, { "-2 1 3": "water", "-1 1 3": "water[level=1]", "0 1 3": "water[level=2]", "1 1 3": "water[level=3]", "2 1 3": "water[level=4]" })
    await context.scene.spawn(projectile, "0.5 1.6 1.5", "{Motion:[0d,0.05d,0.5d]}", { seed: "7" })
    await watch(context, 14)
  })
}

test("entity: a fast arrow splashes into water", async (context) => {
  await yard(context, { "0 0 3": "water", "0 0 4": "water" })
  await arrow(context, "0.5 1.5 0.5", "0d,-0.3d,1.5d")
  await watch(context, 5)
  context.check("sounds", context.player.saw("sound"))
})

test("entity: an arrow stuck under water", async (context) => {
  await yard(context, { "0 1 0": "water", "0 1 1": "water" })
  await arrow(context, "0.5 2.5 0.5", DOWN, ",Fire:2000s")
  await watch(context, 8)
  await context.player.command("data get entity @e[type=arrow,limit=1] Fire")
  await context.step()
  context.check("fire", context.player.messages().at(-1))
})

test("entity: an arrow flies past what is loaded", async (context) => {
  await yard(context)
  await arrow(context, "0.5 40 0.5", "9d,0.5d,0d")
  await watch(context, 40)
})

for (const [name, motion, ticks] of [["in flight", "0d,0.6d,0.3d", 4]] as const) {
  test(`entity: an arrow saved and loaded (${name})`, async (context) => {
    await yard(context)
    await context.scene.spawn("cow", "5.5 1 5.5", "{NoAI:1b,UUID:[I;1,2,3,4]}", { seed: "5" })
    await arrow(context, "0.5 2.5 0.5", motion, ",Owner:[I;1,2,3,4],crit:1b,pickup:1b,PierceLevel:1b")
    await context.step(ticks)
    await context.server.stop()
    const chunk = new SavedWorld(context.server.world).chunk(0, 0, "entities")
    context.check("saved", savedArrow(chunk))
    await context.server.start()
  })
}

for (const [name, blocks, more] of [
  ["onto stone", {}, ""],
  ["with a fall behind it", {}, ",fall_distance:3d"],
  ["through a cobweb", { "0 3 0": "cobweb" }, ""],
  ["through a ladder", { "0 3 -1": "stone", "0 3 0": "ladder[facing=south]" }, ""],
  ["through powder snow", { "0 2 0": "powder_snow" }, ""],
  ["into water", { "0 1 0": "water", "0 2 0": "water" }, ""],
  ["into lava", { "0 2 0": "lava" }, ""],
] as const) {
  test(`entity: how far an arrow has fallen (${name})`, async (context) => {
    await yard(context, blocks)
    await arrow(context, "0.5 5 0.5", DOWN, more)
    for (let tick = 1; tick <= 9; tick++) {
      await context.player.command("data get entity @e[type=arrow,limit=1] fall_distance")
      await context.step(1)
      context.check(`tick ${tick}`, { told: context.player.messages().at(-1), entities: await others(context.server) })
    }
  })
}

for (const [name, y] of [["that crosses the limit", -191.7], ["just above the limit", -191.3], ["put below the limit", -192.5]] as const) {
  test(`entity: an arrow and a snowball below the world (${name})`, async (context) => {
    const { scene, server, step, check } = context
    await seeded(context)
    await scene.spawn("arrow", `0.5 ${y} 0.5`, "{Motion:[0d,-0.5d,0d]}", { seed: "1" })
    await scene.spawn("snowball", `2.5 ${y} 0.5`, "{Motion:[0d,-0.5d,0d]}", { seed: "1" })
    for (let tick = 1; tick <= 3; tick++) {
      await step(1)
      check(`tick ${tick}`, await others(server))
    }
  })
}
