import { test } from "mpt"

const players = ["Alice", "Bob", "Carol", "Dave"] as const

test("player: four place and break at once, ack follows the block", { players }, async ({ scene, players: all, step, check }) => {
  const spots = { Alice: "0 0 0", Bob: "1 0 0", Carol: "0 0 1", Dave: "1 0 1" }
  await scene.floor("stone", { size: 5 })
  for (const name of players) {
    await all[name].hold("oak_planks", 1, { slot: 3 })
    await all[name].use(spots[name])
  }
  await step(1)
  for (const name of players) await all[name].break(spots[name].replace(" 0 ", " 1 "))
  await step(1)
  for (const name of players) {
    check(`${name} heard`, all[name].saw("acknowledged"))
    check(`${name} sees`, Object.values(spots).map((spot) => all[name].block(spot.replace(" 0 ", " 1 "))))
    check(`${name} received`, (await all[name].received()).faults)
  }
})

test("player: offhand click into the air is acknowledged", async ({ player, step, check }) => {
  await player.useOffhand()
  await step(1)
  check("heard", player.saw("acknowledged"))
})

test("player: all see what the others build and switch", { players }, async ({ scene, players: { Alice, Bob, Carol }, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await Alice.use("0 1 0")
  await step(5)
  await Bob.use("0 1 0")
  await step(10)
  await Bob.hold("redstone_lamp")
  await Bob.use("0 0 0", { face: "south" })
  await step(1)
  await Carol.hold("redstone_block")
  await Carol.use("0 0 1", { face: "east" })
  await step(3)
  await Bob.break("1 0 1")
  await step(6)
})

test("player: four all see each other", { players }, async ({ players: all, step, check }) => {
  for (const [index, name] of players.entries()) await all[name].moveTo(`${index} 2 1.5`)
  await step(2)
  for (const name of players) check(name, all[name].entities().map(({ name, pos }) => `${name} at ${pos}`).sort())
})

test("player: a wrong command gets an error message", async ({ player, step, check }) => {
  await player.command("hello \u017c \u{1f600}", { mayBeUnknown: true })
  await step(1)
  await player.command("setblock 0 400 0 stone")
  await step(1)
  check("messages", player.messageKeys())
})
