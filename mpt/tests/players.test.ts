import { test } from "mpt"

const players = ["Alice", "Bob"] as const

test("player: two see each other hold, sneak, swing, leave, rejoin", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 11 })
  await Alice.moveTo("0.5 1 0.5")
  await Bob.moveTo("3.5 1 0.5", { yaw: 90, pitch: 0 })
  await step(5)
  check("Alice sees", Alice.entities())
  check("Bob sees", Bob.entities())
  await Bob.hold("golden_apple")
  await Bob.sneak()
  await step(5)
  check("Bob holds an apple and sneaks", Alice.entity("Bob"))
  await Bob.swing()
  await step(1)
  check("Bob swings", Alice.saw("entity").some(({ entity, change }) => entity === "Bob" && change === "swing"))
  await Bob.leave()
  await step(1)
  check("Bob is gone", Alice.entities())
  await Bob.join()
  await step(5)
  await Bob.moveTo("4.5 1 0.5")
  await step(5)
  check("Bob is back", Alice.entities().map(({ name, pos }) => [name, pos]))
})

test("player: who takes the first step is seen where they stood, and then the step", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 11 })
  await step(3)
  check("nobody has moved", [Alice.entities(), Bob.entities()])
  await Bob.moveTo("3.5 1 0.5")
  await step(5)
  const places = (player: typeof Alice) =>
    player.saw("entity").flatMap((news) => (news.change === "appear" || news.change === "move") && news.pos ? [[news.entity, news.change, news.pos.join(" ")]] : [])
  check("Alice sees", places(Alice))
  check("Bob sees", places(Bob))
})

test("lever: click sound, higher pitch when turned on", async ({ scene, player, step, check }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" })
  await player.use("0 1 0")
  await step(5)
  await player.use("0 1 0")
  await step(5)
  check("sounds", player.saw("sound"))
})

test("player: others see and hear a block break", { players }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.place({ "0 0 0": "stone", "1 0 0": "oak_planks" })
  await Bob.break("1 0 0")
  await step(3)
  check("Alice", Alice.saw("effect"))
  check("Bob", Bob.saw("effect"))
})

test("player: damage lowers health, then it regenerates", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.moveTo("0.5 1 0.5")
  check("before", [player.gameMode, player.health, player.food])
  await player.command("gamemode survival")
  await step(1)
  await player.command("damage Tester 6 minecraft:cactus")
  await step(1)
  check("hurt", [player.gameMode, player.health, player.wasHurt])
  await step(60)
  check("health", player.saw("health"))
})
