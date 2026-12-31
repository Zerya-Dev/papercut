import { type Context, test } from "mpt"
import { answers } from "../tests/data/answers.ts"
import { places, rides } from "../tests/data/riding.ts"

const PIG = 'NoAI:1b,equipment:{saddle:{id:"saddle"}}'

/** Said by where they are, for not every server knows of tags. */
const JOCKEY = "@e[type=chicken,x=-1.5,y=65,z=-1.5,distance=..1,limit=1]"

const look = (context: Context) =>
  answers(context, [
    "data get entity @s RootVehicle.Entity.id",
    "data get entity @e[type=cow,limit=1] Passengers[0].id",
    "data get entity @e[type=cow,limit=1] Passengers[0].Passengers[0].id",
    "data get entity @e[type=cow,limit=1] Passengers[1].id",
    `data get entity ${JOCKEY} IsChickenJockey`,
    `data get entity ${JOCKEY} Passengers[0].IsBaby`,
  ])

async function herd({ scene, player }: Context): Promise<void> {
  await scene.floor("stone", { size: 9 })
  await player.command("time set midnight")
  await player.command("gamemode survival")
  await scene.spawn("cow", "-2.5 1 0.5", "{NoAI:1b,Passengers:[{id:pig,NoAI:1b,Passengers:[{id:chicken,NoAI:1b}]},{id:sheep,NoAI:1b}]}")
  await scene.spawn("chicken", "-2.5 1 -2.5", "{NoAI:1b,IsChickenJockey:1b,Passengers:[{id:zombie,NoAI:1b,IsBaby:1b}]}")
}

/** The player stands at a pig of their own and gets on. */
async function mount({ scene, player, step }: Context, more = ""): Promise<void> {
  await scene.spawn("pig", "2.5 1 0.5", `{${PIG}${more}}`)
  await player.moveTo("0.5 1 0.5", { ground: true })
  await step(2)
  await player.command("ride @s mount @e[type=pig,sort=nearest,limit=1]")
  await step(3)
}

/** Without the numbers, for loading gives no order. */
const loaded = async (context: Context) => (await places(context)).map((place) => place.replace(/#\d+/g, "")).sort()

test("riding: riders and vehicles, and a player on a pig, across restarts", { timeout: 60_000 }, async (context) => {
  const { player, server, step, check } = context
  await herd(context)
  await mount(context)
  for (const restart of [1, 2, 3]) {
    const before = player.saw("entity").length
    await server.restart()
    await player.join()
    await step(3)
    check(`data after restart ${restart}`, await look(context))
    check(`placed after restart ${restart}`, await loaded(context))
    check(`told after restart ${restart}`, player.saw("entity").slice(before).filter((probe: any) => probe.change === "passengers" && probe.passengers.includes(player.name)).length > 0)
  }
})

test("riding: a player leaves while riding and comes back", async (context) => {
  const { player, step, check } = context
  await herd(context)
  await mount(context, ",Passengers:[]")
  await player.leave()
  await step(2)
  check("while away", await places(context))
  await player.join()
  await step(3)
  check("back", [...(await places(context)), ...(await look(context))])
})

test("riding: a player leaves a pig that carries a chicken too", async (context) => {
  const { player, step, check } = context
  await herd(context)
  await mount(context, ",Passengers:[{id:chicken,NoAI:1b}]")
  check("on", await places(context))
  await player.leave()
  await step(2)
  check("while away", await places(context))
  await player.join()
  await step(3)
  check("back", [...(await places(context)), ...(await look(context))])
})

test("riding: two players share a pig and one leaves", { players: ["Alice", "Bob"] as const }, async ({ scene, players: { Alice, Bob }, step, check, server, player }) => {
  await scene.floor("stone", { size: 9 })
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  // Who was in the world before the test may or may not be known to the other. Moving apart makes them meet.
  await Bob.moveTo("0.5 1 -3.5", { ground: true })
  await Alice.moveTo("-2.5 1 0.5", { ground: true })
  await step(3)
  const pig = "@e[type=pig,limit=1]"
  await Alice.command(`ride Alice mount ${pig}`)
  await step(1)
  await Alice.command(`ride Bob mount ${pig}`)
  await step(2)
  const all = async () => (await server.entities()).map((entity) => entity.type).sort()
  check("on", [await all(), Bob.messages().length, ...rides(player).filter((probe: any) => probe.change === "passengers")])
  await Alice.leave()
  await step(2)
  check("one left", [await all(), ...rides(Bob).filter((probe: any) => probe.change === "passengers")])
  await Bob.leave()
  await Alice.join()
  await step(3)
  check("the other too, the first back", await all())
})
