import { test } from "mpt"

test("connection: status shows the version and answers the ping", async ({ server, check }) => {
  check("status", await server.status())
})

test("connection: login sends identity, registries, tags and spawn", async ({ server, check }) => {
  const [visitor] = await server.visit(["Newcomer"])
  check("welcome", await visitor!.welcome())
  check("received", await visitor!.received())
})

test("connection: compressed packets carry the same content", { compression: 256 }, async ({ scene, server, player, step, check }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  // Longer than the threshold, so that the player has to compress it.
  await player.command(`setblock 2 65 1 stone${" ".repeat(300)}`)
  await player.use("0 1 0")
  await step(2)
  const [visitor] = await server.visit(["Newcomer"])
  check("welcome", await visitor!.welcome())
  check("received", await visitor!.received())
  check("blocks", await visitor!.blocks())
})

test("connection: forty players join at once", async ({ server, player, check }) => {
  const names = Array.from({ length: 40 }, (_, index) => `Guest${index}`)
  const guests = await server.visit(names)
  const welcomes = []
  const received = []
  for (const guest of guests) {
    const { uuid, ...welcome } = await guest.welcome()
    welcomes.push({ name: guest.name, uuid })
    received.push(JSON.stringify([welcome, await guest.received()]))
  }
  check("ids", welcomes)
  check("all got the same", new Set(received).size)
  check("seen by the player", player.entities("player").map(({ name }) => name).sort())
  check("connections that ended", guests.filter((guest) => guest.goodbye() !== null).length)
  check("status", await server.status())
})

test("connection: second login with a name ends the first one", async ({ server, player, step, check }) => {
  const [first] = await server.visit(["Twin"])
  check("alone", first!.goodbye())
  const [second] = await server.visit(["Twin"])
  await step(1)
  check("first", first!.goodbye())
  check("second", second!.goodbye())
  check("same id", (await first!.welcome()).uuid === (await second!.welcome()).uuid)
  check("seen by the player", player.entities("player").map(({ name }) => name))
})

test("connection: server exits when its driver is gone", async ({ server, step, check }) => {
  await server.visit(["Guest"])
  await step(1)
  check("exit code", await server.end())
})
