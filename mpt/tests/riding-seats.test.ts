import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { arrival, one, places, rides, sources } from "./data/riding.ts"
import { CANNOT_WALK, night } from "./data/mobs.ts"

const RIDERS = {
  "zombie": "id:zombie",
  "baby zombie": "id:zombie,IsBaby:1b",
  "cow": "id:cow",
  "pig": "id:pig",
  "chicken": "id:chicken",
  "sheep": "id:sheep",
}

/** Six of one kind in a row, each with another kind on it, are thrown forward and up. */
async function seats(context: Context, vehicle: string): Promise<void> {
  const { scene, step, check } = context
  await scene.floor("stone", { size: 25 })
  await night(context)
  let x = -8.5
  for (const [index, rider] of Object.values(RIDERS).entries()) {
    const [kind, ...more] = vehicle === "baby zombie" ? ["zombie", "IsBaby:1b"] : [vehicle]
    const data = [...more, CANNOT_WALK, "Rotation:[90f,0f]", "Motion:[0.3d,0.42d,0.1d]", `Passengers:[{${rider},${CANNOT_WALK}}]`].join(",")
    await scene.spawn(kind!, `${x} 1 0.5`, `{${data}}`, { seed: String(index + 1) })
    x += 3
  }
  for (const [tick, wait] of [[1, 1], [2, 1], [4, 2], [8, 4], [30, 22]] as const) {
    await step(wait)
    check(`tick ${tick}`, await places(context))
  }
  check("their sources", await sources(context))
}

for (const vehicle of ["zombie", "baby zombie", "cow", "pig", "chicken", "sheep"]) {
  test(`riding: six kinds sit on a ${vehicle}`, (context) => seats(context, vehicle))
}

/** Two and three passengers, which only commands can make, and where each sits. */
test("riding: several on one cow", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await night(context)
  await scene.spawn("cow", "0.5 1 0.5", "{NoAI:1b,Rotation:[90f,0f],Passengers:[{id:zombie,NoAI:1b},{id:chicken,NoAI:1b},{id:pig,NoAI:1b}]}")
  await step(1)
  check("three", await places(context))
  await player.command(`ride ${one("zombie")} dismount`)
  await step(1)
  check("the first left", await places(context))
  await player.command(`ride ${one("zombie")} mount ${one("cow")}`)
  await step(1)
  check("and came back", await places(context))
  check("seen", rides(player))
})

test("riding: a player on a pig that already carries somebody", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await night(context)
  await player.command("gamemode survival")
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b,Passengers:[{id:chicken,NoAI:1b}]}")
  await step(1)
  check("answer", await answers(context, [`ride @s mount ${one("pig")}`]))
  await step(2)
  check("placed", await places(context))
  check("seen", rides(player))
})

/** What somebody learns who comes when they already ride. */
async function arrive(context: Context, data: string): Promise<void> {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await night(context)
  await scene.spawn("cow", "2.5 1 0.5", data)
  await step(5)
  const before = player.saw("entity").length
  await player.leave()
  await step(1)
  await player.join()
  await step(3)
  check("seen", arrival(player.saw("entity").slice(before)))
}

test("riding: who comes later, a pig on a cow and a chicken on the pig", (context) =>
  arrive(context, "{NoAI:1b,Passengers:[{id:pig,NoAI:1b,Passengers:[{id:chicken,NoAI:1b}]}]}"))

test("riding: who comes later, two on a cow", (context) =>
  arrive(context, "{NoAI:1b,Passengers:[{id:zombie,NoAI:1b,IsBaby:1b},{id:sheep,NoAI:1b,Passengers:[{id:chicken,NoAI:1b}]}]}"))

const players = ["Tester", "Watcher"] as const

test("riding: who comes later, a player on a pig", { players }, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Watcher.leave()
  await Tester.command("gamemode survival")
  const pig = await scene.spawn("pig", "2.5 1 0.5", '{NoAI:1b,equipment:{saddle:{id:"saddle"}}}')
  await Tester.moveTo("0.5 1 0.5", { ground: true })
  await step(2)
  await Tester.interact(pig)
  await step(3)
  await Watcher.join()
  await step(3)
  check("seen", arrival(Watcher.saw("entity")))
})
