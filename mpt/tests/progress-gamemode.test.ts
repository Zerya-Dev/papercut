import { test, type Player } from "mpt"

const players = ["Alice", "Bob"] as const

/** The mode, everything about it that the player was told in order, and what the chat said. */
const told = (player: Player) => ({
  mode: player.gameMode,
  news: player.saw("gamemode", "abilities", "entity").filter((probe) => probe.kind !== "entity" || probe.change === "event"),
  chat: player.messageKeys(),
})

test("gamemode: the switcher goes through all four modes", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.moveTo("0.5 1 0.5")
  for (const mode of ["survival", "adventure", "spectator", "creative"] as const) {
    await player.switchMode(mode)
    await step()
    check(mode, told(player))
  }
  check("words", player.messages())
})

test("gamemode: the switcher asks for the mode one is in", async ({ player, step, check }) => {
  await player.switchMode("creative")
  await step(3)
  check("nothing", told(player))
  await player.switchMode("survival")
  await player.switchMode("survival")
  await step()
  check("once", told(player))
})

test("gamemode: below level 2 the switcher is not heard", async ({ server, player, step, check }) => {
  for (const level of [0, 1, 2] as const) {
    await server.rights("Tester", level)
    await step()
    await player.switchMode("survival")
    await step()
    check(`level ${level}`, told(player))
  }
})

test("gamemode: every change of rights is told", async ({ server, player, step, check }) => {
  for (const level of [0, 1, 2, 3, 4, 4, 0] as const) {
    await server.rights("Tester", level)
    await step()
  }
  check("events", told(player))
})

test("gamemode: other operators hear of a switch", { players }, async ({ server, players: { Alice, Bob }, step, check }) => {
  // Only those on the list of operators hear, not everyone whose level would be enough.
  await server.rights("Alice", 4)
  await Bob.switchMode("survival")
  await step()
  check("Alice", [Alice.messages(), Alice.messageKeys()])
  check("Bob", [Bob.messages(), Bob.messageKeys()])
  await server.rights("Alice", 1)
  await step()
  await Bob.switchMode("adventure")
  await step()
  check("Alice with level 1", Alice.messageKeys())
  await server.rights("Alice", 0)
  await step()
  await Bob.switchMode("creative")
  await step()
  check("Alice without rights", Alice.messageKeys())
  check("Bob at last", Bob.messageKeys())
})

test("gamemode: without command feedback the switch is silent", { players }, async ({ players: { Alice, Bob }, step, check }) => {
  await Alice.command("gamerule send_command_feedback false")
  await step()
  await Bob.switchMode("survival")
  await step()
  check("Bob", told(Bob))
  check("Alice", Alice.messageKeys())
})

test("gamemode: the rights are told again after a respawn", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.moveTo("0.5 1 0.5")
  await player.command("gamemode survival")
  await player.command("kill")
  await step(2)
  await player.respawn()
  await step(3)
  check("told", told(player))
  await player.switchMode("creative")
  await step()
  check("after", told(player))
})

test("gamemode: the rights are told again in another dimension", { dimensions: true }, async ({ player, step, check }) => {
  await player.command("execute in the_nether run tp @s 0.5 100 0.5")
  await step(5)
  check("there", [player.dimension(), told(player)])
  await player.switchMode("spectator")
  await step()
  check("switched", told(player))
})

test("gamemode: a reload tells no rights", async ({ player, step, check }) => {
  await player.command("reload")
  await step(10)
  check("told", told(player))
})

test("gamemode: flying ends near the ground, not high above it", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  for (const y of ["1", "1.5", "1.99", "2", "4"]) {
    await player.moveTo(`0.5 ${y} 0.5`, { ground: false })
    await player.switchMode("spectator")
    await step()
    await player.switchMode("creative")
    await step()
    check(y, player.saw("abilities").slice(-4))
  }
  await player.fly(true)
  await player.moveTo("0.5 4 0.5", { ground: false })
  await player.switchMode("survival")
  await step()
  check("survival in the air", player.saw("abilities").slice(-2))
})

test("gamemode: a spectator leaves the minecart", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 7 })
  await Alice.moveTo("2.5 1 0.5")
  await Bob.moveTo("0.5 1 2.5")
  await scene.spawn("minecart", "0.5 1 0.5")
  await step(3)
  await Alice.interact("minecart")
  await step(3)
  await Alice.switchMode("survival")
  await step(3)
  check("survival", Bob.saw("entity").filter((news) => news.entity === "minecart"))
  await Alice.switchMode("spectator")
  await step(3)
  check("spectator", [Bob.saw("entity").filter((news) => news.entity === "minecart"), Bob.entity("Alice"), Alice.entity("minecart")])
})

test("gamemode: a spectator stops eating", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.give("golden_apple", 2, { slot: "hotbar.0" })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await step()
  await player.useAhead(4)
  await step(10)
  await player.switchMode("spectator")
  await step()
  await player.switchMode("survival")
  await step(40)
  check("apples", [player.inventory, player.food, player.health])
})
