import { test } from "mpt"
import { at } from "./data/spawning.ts"
import { arm, build, buildFar, read, remember, watch, x } from "./data/appear.ts"

const large = { room: "large", timeout: 300_000 } as const
const far = { ...large, players: ["Tester", "Builder"] } as const

test("appear: who joins after a restart finds the chunks around the spawn running", large, async (context) => {
  const { player, server, step, check } = context
  const ks = [0, 2, 3]
  await build(context, ks)
  await arm(player, step, ks)
  await remember(context, ks)
  await server.stop()
  await server.start()
  await player.join()
  for (const k of ks) check(`join tick, chunk ${k}`, await read(context, k))
  check("after", await watch(context, ks, 6))
})

test("appear: chunks further from the spawn start a tick after the join", large, async (context) => {
  const { player, server, step, check } = context
  const ks = [4, 6, 9]
  await build(context, ks)
  await arm(player, step, ks)
  await remember(context, ks)
  await server.stop()
  await server.start()
  await player.join()
  for (const k of ks) check(`join tick, chunk ${k}`, await read(context, k))
  check("after", await watch(context, ks, 6))
})

test("appear: without a player nothing of a chunk runs", large, async (context) => {
  const { player, server, step, check } = context
  await build(context, [0])
  await arm(player, step, [0])
  await remember(context, [0])
  await server.stop()
  await server.start()
  await step(20)
  await player.join()
  check("join tick", await read(context, 0))
  check("after", await watch(context, [0], 6))
})

test("appear: a forced chunk runs after a restart with nobody there", large, async (context) => {
  const { player, server, step, check } = context
  await build(context, [9])
  await player.command(`forceload add ${x(9) + 1} 0`)
  await arm(player, step, [9])
  await server.stop()
  await server.start()
  for (let i = 0; i < 10 && !(await server.entities("pig")).some((pig) => pig.age! >= 1); i++) await step(1)
  const seen: string[] = []
  for (let i = 0; i < 6; i++) {
    seen.push(await read(context, 9))
    await step(1)
  }
  check("from the first tick of the pig", seen)
})

test("appear: a chunk a player walks towards starts its blocks before its mobs", far, async (context) => {
  const { player, players, server, step, check } = context
  await buildFar(players.Builder, step, 20)
  await arm(players.Builder, step, [20])
  await remember(context, [20])
  await players.Builder.leave()
  await server.stop()
  await server.start()
  await player.join()
  await step(3)
  const seen: string[] = []
  for (let along = 8; along <= 192; along += 8) {
    await player.moveTo(`${along} 2 0.5`)
    await step(1)
    seen.push(`at ${along}, chunk ${await read(context, 20)}`)
  }
  check("ticks", seen)
})

test("appear: a teleport to a saved chunk starts it in the third tick after", far, async (context) => {
  const { player, players, server, step, check } = context
  await buildFar(players.Builder, step, 20)
  await arm(players.Builder, step, [20])
  await remember(context, [20])
  await players.Builder.leave()
  await server.stop()
  await server.start()
  await player.join()
  await step(3)
  await player.command(`tp @s ${at(x(18), 2, 0)}`)
  check("ticks", await watch(context, [20], 10))
})

test("appear: what is in another dimension starts when a player arrives", { ...far, dimensions: true }, async (context) => {
  const { player, players, server, step, check } = context
  const nether = { in: "the_nether" }
  const builder = players.Builder
  await builder.command(`execute in the_nether run tp @s ${at(x(2), 120, 0)}`)
  await step(2)
  await builder.command(`execute in the_nether run fill ${at(x(2) - 3, 119, -3)} ${at(x(2) + 3, 119, 3)} stone`)
  await builder.command(`execute in the_nether run summon pig ${at(x(2), 120, 0.5)} {NoAI:1b}`)
  await step(1)
  await builder.leave()
  await server.stop()
  await server.start()
  await player.join()
  await step(3)
  await player.command(`execute in the_nether run tp @s ${at(x(2) - 4, 120, 0)}`)
  const seen: string[] = []
  for (let tick = 1; tick <= 8; tick++) {
    await step(1)
    seen.push(`tick ${tick}: ${(await server.entities("pig", nether)).map((pig) => pig.age).join() || "not there"}`)
  }
  check("ticks", seen)
})
