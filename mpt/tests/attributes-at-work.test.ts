import { test, type Player } from "mpt"

/** Changes attributes of a survival player who stands still and does not heal. */
async function survive(player: Player, step: (ticks?: number) => Promise<void>, attributes: Record<string, number> = {}, at = "0.5 1 0.5"): Promise<void> {
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  for (const [name, base] of Object.entries(attributes)) await player.command(`attribute @s ${name} base set ${base}`)
  await player.moveTo(at, { yaw: -90, pitch: 0, ground: true })
  await step(2)
}

for (const [name, attributes] of [
  ["as usual", {}], ["safe_fall_distance 6", { safe_fall_distance: 6 }], ["safe_fall_distance -2", { safe_fall_distance: -2 }],
  ["fall_damage_multiplier 1.5", { fall_damage_multiplier: 1.5 }], ["fall_damage_multiplier 0", { fall_damage_multiplier: 0 }], ["armor 20", { armor: 20 }],
] as const) {
  test(`attribute: a fall of 9 blocks (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 5 })
    await survive(player, step, attributes)
    await player.command("tp Tester 1.5 74 1.5")
    await step(2)
    for (const y of [7, 4]) {
      await player.moveTo(`0.5 ${y} 0.5`, { ground: false })
      await step()
    }
    await player.moveTo("0.5 1 0.5", { ground: true })
    await step(3)
    check("health", player.health)
  })
}

for (const [armor, toughness] of [[0, 0], [10, 0], [20, 0], [20, 8], [30, 20], [0, 20]]) {
  test(`attribute: armor ${armor} and toughness ${toughness} against damage`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 5 })
    await survive(player, step, { armor, armor_toughness: toughness })
    for (const harm of ["cactus", "player_attack", "generic"]) {
      await player.command(`damage @s 6 minecraft:${harm}`)
      await step(30)
      check(harm, player.health)
    }
  })
}

for (const [name, attributes] of [["bare", {}], ["armor 10", { armor: 10 }], ["armor 20, armor_toughness 8", { armor: 20, armor_toughness: 8 }]] as const) {
  for (const [thing, block, hurt] of [["an anvil", 'id:"minecraft:anvil"', 2], ["a spike", 'id:"minecraft:pointed_dripstone",properties:{vertical_direction:"down"}', 6]] as const) {
    test(`attribute: ${thing} falls on a player and a cow (${name})`, async ({ scene, player, server, step, check }) => {
      await scene.floor("stone", { size: 9 })
      const own = [["max_health", 30], ...Object.entries(attributes)].map(([id, base]) => `{id:${id},base:${base}d}`)
      await scene.spawn("cow", "2.5 1 0.5", `{NoAI:1b,Health:30f,attributes:[${own.join()}]}`)
      await survive(player, step, attributes)
      const data = `{BlockState:{${block}},HurtEntities:1b,FallHurtAmount:${hurt}f,FallHurtMax:40}`
      for (const x of [0.5, 2.5]) await scene.spawn("falling_block", `${x} 4 0.5`, data, { seed: "902766" })
      await step(20)
      check("health of the player and the cow", [player.health, ...(await server.entities("cow")).map(({ health }) => health)])
    })
  }
}

test("attribute: heals up to another limit", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await survive(player, step)
  await player.command("gamerule natural_health_regeneration true")
  await player.command("attribute @s max_health base set 23")
  await step(120)
  check("more than usual", player.saw("health").filter(({ tick }) => tick > 1))
  await player.command("attribute @s max_health base set 6")
  await player.command("damage @s 4 minecraft:generic")
  await step(120)
  check("less than usual", player.health)
})

for (const [name, attributes, distance] of [
  ["5.9 blocks away", {}, 5.9], ["6.1 blocks away", {}, 6.1],
  ["entity_interaction_range 1, 3.9 blocks away", { entity_interaction_range: 1 }, 3.9], ["entity_interaction_range 1, 4.1 blocks away", { entity_interaction_range: 1 }, 4.1],
] as const) {
  test(`attribute: a blow at a cow (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 17 })
    // From the eyes to the nearest edge of the cow, which is 0.22 lower.
    const cow = await scene.spawn("cow", `${(0.95 + Math.sqrt(distance ** 2 - 0.22 ** 2)).toFixed(3)} 1 0.5`, "{NoAI:1b}")
    await survive(player, step, attributes)
    await player.attack(cow)
    await step(2)
    check("the cow", (await server.entities("cow")).map(({ health }) => health))
  })
}

test("attribute: strength and speed of blows", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  const cow = await scene.spawn("cow", "2.5 1 0.5", "{NoAI:1b,Health:1000f,attributes:[{id:max_health,base:1000d}]}")
  await survive(player, step)
  const health: Record<string, (number | undefined)[]> = {}
  for (const [damage, speed] of [[1, 4], [5, 4], [5, 1], [5, 0.25], [0, 4]]) {
    await player.command(`attribute @s attack_damage base set ${damage}`)
    await player.command(`attribute @s attack_speed base set ${speed}`)
    const seen: (number | undefined)[] = []
    for (const pause of [100, 12, 30]) {
      await step(pause)
      await player.attack(cow)
      await step()
      seen.push(...(await server.entities("cow")).map(({ health }) => health))
    }
    health[`attack_damage ${damage}, attack_speed ${speed}`] = seen
  }
  check("health of the cow", health)
})

test("attribute: steps over a low wall", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.place({ "2 1 0": "glass_pane[north=true,south=true]" })
  const seen: Record<string, unknown> = {}
  for (const height of [0.6, 0.9, 1, 1.5]) {
    await survive(player, step, { step_height: height }, "1.6 1 0.5")
    const before = player.saw("refused").length
    await player.tryMoveTo("2.9 1 0.5", { ground: true })
    await step(2)
    seen[`step_height ${height}`] = player.saw("refused").length - before
  }
  check("times sent back", seen)
})

for (const [name, attributes, block, tool] of [
  ["mining_efficiency 10, pickaxe", { mining_efficiency: 10 }, "stone", "wooden_pickaxe"],
  ["mining_efficiency 10, hand", { mining_efficiency: 10 }, "dirt", undefined], ["block_break_speed 0.5", { block_break_speed: 0.5 }, "dirt", undefined],
  ["block_break_speed 0, dirt", { block_break_speed: 0 }, "dirt", undefined], ["block_break_speed 0, short grass", { block_break_speed: 0 }, "short_grass", undefined],
  ["block_break_speed 0.001, short grass", { block_break_speed: 0.001 }, "short_grass", undefined],
] as const) {
  test(`attribute: breaking a block (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("dirt", { size: 7 })
    const pos = "2 1 0"
    await scene.place({ [pos]: block })
    if (tool) await player.give(tool, 1, { slot: "hotbar.0" })
    await survive(player, step, attributes)
    await player.break(pos, "start")
    await step()
    await player.break(pos, "stop")
    let ticks = 1
    for (; player.block(pos) === block && ticks < 100; ticks++) await step()
    check("ticks", ticks)
  })
}

test("attribute: of a cow", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 7 })
  await scene.spawn("cow", "3.5 1 0.5", "{NoAI:1b}")
  await step()
  const cow = "@e[type=cow,limit=1]"
  const seen: Record<string, unknown> = {}
  const say = async (command: string) => {
    const before = player.messageKeys().length
    await player.command(command)
    await step(12)
    seen[command] = [...player.messageKeys().slice(before), (await server.entities("cow")).map(({ health }) => health)]
  }
  for (const name of ["max_health", "movement_speed", "follow_range", "tempt_range", "scale", "attack_damage", "block_break_speed"]) {
    await say(`attribute ${cow} ${name} get`)
  }
  for (const change of [
    "max_health base set 8", "max_health modifier add a:b 0.5 add_multiplied_base", "max_health get", "max_health modifier remove a:b", "armor base set 20",
    "armor_toughness base set 8", "movement_speed base set 0.5", "movement_speed base reset", "luck base set 1",
  ]) await say(`attribute ${cow} ${change}`)
  await say(`damage ${cow} 5 minecraft:cactus`)
  await say(`damage ${cow} 1 minecraft:generic`)
  await player.command(`attribute ${cow} max_health base set 2`)
  await say(`damage ${cow} 1 minecraft:generic`)
  check("answers and health", seen)
})

for (const [name, attribute, base, spawned] of [
  ["knockback_resistance 0.5", "knockback_resistance", 0.5, "1.5 1 0.5"], ["knockback_resistance 1", "knockback_resistance", 1, "1.5 1 0.5"],
  ["safe_fall_distance 1", "safe_fall_distance", 1, "1.5 7 0.5"], ["fall_damage_multiplier 2", "fall_damage_multiplier", 2, "1.5 7 0.5"],
  ["step_height 0.4", "step_height", 0.4, "1.5 1 0.5"], ["step_height 1", "step_height", 1, "1.5 1 0.5"],
] as const) {
  test(`attribute: a cow after a change (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.floor("stone", { size: 17 })
    if (attribute === "step_height") await scene.place(base === 1 ? { "3 1 0": "stone", "4 1 0": "stone" } : { "3 1 0": "stone_slab", "4 1 0": "stone_slab" })
    const motion = attribute === "step_height" ? "[0.9d,0d,0d]" : "[0d,0d,0d]"
    const cow = await scene.spawn("cow", spawned, `{Health:40f,Motion:${motion},attributes:[{id:max_health,base:40d},{id:movement_speed,base:0d}]}`)
    await player.command(`attribute @e[type=cow,limit=1] ${attribute} base set ${base}`)
    await survive(player, step)
    if (attribute === "knockback_resistance") await player.attack(cow)
    await step(25)
    check("the cow", (await server.entities("cow")).map(({ health, pos }) => [health, pos]))
  })
}
