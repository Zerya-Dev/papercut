import { type Context, test } from "mpt"
import { field, news, swelling } from "./data/creeper.ts"
import { fields } from "./data/mobs.ts"
import { at } from "./data/spawning.ts"

const players = ["Alice", "Bob"] as const
const STILL = "attributes:[{id:movement_speed,base:0}]"

async function ready({ scene, players: { Alice, Bob }, server, step }: Context<typeof players[number]>, data = `{${STILL}}`, blocks: Record<string, string> = {}): Promise<string> {
  await field({ scene } as Context, blocks)
  await Alice.command("time set midnight")
  await server.worldRandom("12")
  await Alice.moveTo("-0.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  await Bob.moveTo("-8.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  const creeper = await scene.spawn("creeper", "1.5 1 0.5", data, { seed: "1" })
  await step(5)
  return creeper
}

for (const item of ["flint_and_steel", "fire_charge"]) {
  for (const [mode, ai] of [["survival", ",NoAI:1b"], ["creative", ""]] as const) {
    test(`creeper: lit with ${item} in ${mode}${ai && " with NoAI"}`, { players }, async (context) => {
      const { players: { Alice, Bob }, check } = context
      const creeper = await ready(context, `{${STILL}${ai}}`)
      await Alice.command(`gamemode ${mode}`)
      await Alice.give(item, item === "fire_charge" ? 3 : 1, { slot: "weapon.mainhand" })
      await context.step(1)
      await Alice.interact(creeper)
      check("swelling", await swelling(context, 33))
      check("what the other one is sent", news(Bob))
      check("sounds of the one who lit it", Alice.saw("sound").map(({ tick, sound }) => `${tick} ${sound}`))
      check("held", Alice.inventory)
    })
  }
}

test("creeper: what it says it saves before and after it is lit", { players }, async (context) => {
  const { players: { Alice }, check, step } = context
  const creeper = await ready(context)
  const saved = () => fields({ ...context, player: Alice, step } as unknown as Context, "creeper" as never, ["powered", "Fuse", "ExplosionRadius", "ignited"])
  check("before", await saved())
  await Alice.hold("flint_and_steel")
  await step(1)
  await Alice.interact(creeper)
  check("lit", await saved())
  check("swelling", await swelling(context, 25))
})

test("creeper: a dispenser with flint and steel does not light it", { players }, async (context) => {
  const { players: { Alice, Bob }, check } = context
  await ready(context, undefined, { "2 1 0": "dispenser[facing=west]" })
  await Alice.command(`item replace block ${at(2, 1, 0)} container.0 with flint_and_steel`)
  await Alice.command(`setblock ${at(3, 1, 0)} redstone_block`)
  check("swelling", await swelling(context, 12))
  await Alice.command("data get entity @e[type=creeper,limit=1] ignited")
  await context.step(1)
  check("answer", Alice.messageKeys().slice(-1))
  check("what the other one is sent", news(Bob))
})
