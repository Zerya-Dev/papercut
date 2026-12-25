import { type Context, type Player, test } from "mpt"

/** What the server says to somebody in their first moment. */
async function arrival(server: Context["server"], name: string): Promise<unknown> {
  const [visitor] = await server.visit([name])
  const { gameMode, dimension, pos, yaw, pitch } = await visitor!.welcome()
  return { gameMode, dimension, pos, yaw, pitch }
}

const PLACES = {
  "above the ground": ["creative", "10.25 80.5 -20.75 45.5 -30"],
  "far away at negative coordinates": ["creative", "-1000.5 70 -513.03125 -179.5 90"],
  "in survival mode": ["survival", "3.5 65 -2.5 90 0"],
  "in adventure mode": ["adventure", "-3.3 65 2.7 0 12.25"],
  "in spectator mode": ["spectator", "0.5 -40 0.5 12 34"],
} as const

test("player: comes back where they left (place, look, mode)", { timeout: 60_000 }, async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  const names = Object.keys(PLACES).map((_, index) => `Guest${index}`)
  await server.visit(names)
  for (const [index, [mode, place]] of Object.values(PLACES).entries()) {
    await player.command(`gamemode ${mode} ${names[index]}`)
    await player.command(`tp ${names[index]} ${place}`)
  }
  await step(3)
  for (const time of ["first", "second"]) {
    await server.restart()
    const arrivals: Record<string, unknown> = {}
    for (const [index, name] of Object.keys(PLACES).entries()) arrivals[name] = await arrival(server, names[index]!)
    check(`arrivals after the ${time} restart`, arrivals)
    check(`a player who was never there after the ${time} restart`, await arrival(server, `New${time}`))
  }
})

const carried = async (player: Player) => ({ chosen: (await player.items()).selected, ...player.inventory })

test("player: keeps 41 slots and the chosen one", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 3 })
  const fits = ["stone", "dirt", "oak_log", "redstone", "bread", "stick", "torch", "ender_pearl", "wheat"]
  for (let slot = 0; slot < 9; slot++) await player.give(fits[slot]!, slot === 7 ? 16 : slot * 7 + 1, { slot: `hotbar.${slot}` })
  for (let slot = 0; slot < 27; slot++) await player.give(fits[(slot * 5) % 7]!, 64 - slot * 2, { slot: `inventory.${slot}` })
  await player.give("diamond_boots[damage=5]", 1, { slot: "armor.feet" })
  await player.give("iron_leggings", 1, { slot: "armor.legs" })
  await player.give("golden_chestplate[damage=30]", 1, { slot: "armor.chest" })
  await player.give("leather_helmet", 1, { slot: "armor.head" })
  await player.give("shield[damage=100]", 1, { slot: "weapon.offhand" })
  await player.select(6)
  await step(2)
  check("before", await carried(player))
  for (const time of ["first", "second"]) {
    await server.restart()
    await player.join()
    await step(1)
    check(`after the ${time} restart`, await carried(player))
  }
})

test("player: keeps health and food", async ({ scene, player, server, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await player.command("gamerule natural_health_regeneration false")
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await player.command("damage @s 7")
  await step(20)
  check("before", [player.health, player.food, player.gameMode])
  for (const time of ["first", "second"]) {
    await server.restart()
    await player.join()
    await step(5)
    check(`after the ${time} restart`, [player.health, player.food, player.gameMode])
  }
})

test("player: two players come back in another order", { players: ["Alice", "Bob"] }, async ({ players: { Alice, Bob }, server, step, check }) => {
  await Alice.give("diamond", 3)
  await Bob.give("stone", 5)
  await step(1)
  await server.restart()
  await Bob.join()
  await Alice.join()
  await step(1)
  check("Alice", Alice.inventory)
  check("Bob", Bob.inventory)
})
