import { type Context, test } from "mpt"
import { at, BOTTOM, box, midnight } from "./data/spawning.ts"

const FLOOR = BOTTOM + 1

async function stage({ scene, player, step }: Context, floor = "stone"): Promise<void> {
  await scene.place(box(floor, [34, BOTTOM, 2], [42, BOTTOM, 10]))
  await player.command(`tp @s ${at(38, FLOOR, 4)}`)
  await step(1)
}

const left = async ({ server }: Context) => (await server.entities()).map(({ type, pos }) => `${type} at ${pos.join(" ")}`)

for (const distance of [127, 129]) {
  test(`entity: a zombie ${distance} away from the player`, async (context) => {
    const { scene, player, step, check } = context
    await stage(context)
    await midnight(context)
    await player.command(`tp @s ${at(38.5, FLOOR + distance, 6.5)}`)
    await step(1)
    await scene.spawn("zombie", `38.5 ${FLOOR} 6.5`, "{NoAI:1b}")
    check("before its tick", await left(context))
    await step(1)
    check("after it", await left(context))
  })
}

test("entity: who stays when the player is 200 away", async (context) => {
  const { scene, player, step, check } = context
  await stage(context)
  await midnight(context)
  await player.command("gamemode survival")
  await player.give('name_tag[custom_name="Bob"]')
  const named = await scene.spawn("zombie", `37.5 ${FLOOR} 6.5`, "{NoAI:1b}")
  await step(1)
  await player.interact(named)
  await step(1)
  await player.command("gamemode creative")
  await scene.spawn("zombie", `40.5 ${FLOOR} 6.5`, '{NoAI:1b,CustomName:"Carl"}')
  await scene.spawn("zombie", `41.5 ${FLOOR} 6.5`, "{NoAI:1b}")
  await scene.spawn("zombie", `39.5 ${FLOOR} 8.5`, "{NoAI:1b,PersistenceRequired:1b}")
  await scene.spawn("sheep", `36.5 ${FLOOR} 8.5`, "{NoAI:1b}")
  await step(1)
  check("near", await left(context))
  await player.command(`tp @s ${at(38, FLOOR + 200, 4)}`)
  await step(3)
  check("far", await left(context))
})

test("entity: peaceful removes zombies and leaves a sheep", async (context) => {
  const { scene, player, step, check } = context
  await stage(context)
  await midnight(context)
  await scene.spawn("zombie", `37.5 ${FLOOR} 6.5`, "{NoAI:1b}")
  await scene.spawn("zombie", `39.5 ${FLOOR} 6.5`, "{NoAI:1b,PersistenceRequired:1b}")
  await scene.spawn("sheep", `36.5 ${FLOOR} 8.5`, "{NoAI:1b}")
  await step(1)
  await player.command("difficulty peaceful")
  await step(1)
  check("left", await left(context))
})

for (const seed of ["1", "4"]) {
  test(`entity: a zombie 40 away goes by chance (seed ${seed})`, async (context) => {
    const { scene, player, step, check } = context
    await stage(context, "glowstone")
    await midnight(context)
    await player.command(`tp @s ${at(38.5, FLOOR + 40, 6.5)}`)
    await step(1)
    const zombie = await scene.spawn("zombie", `38.5 ${FLOOR} 6.5`, "{attributes:[{id:movement_speed,base:0}]}", { seed })
    await step(600)
    const gone = player.saw("entity").find((probe) => probe.entity === zombie && probe.change === "disappear")
    check("gone in tick", gone?.tick ?? "not yet")
  })
}
