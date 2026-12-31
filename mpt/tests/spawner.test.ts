import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { at, BOTTOM, box } from "./data/spawning.ts"

const FLOOR = BOTTOM + 1
const SPAWNER = at(38, FLOOR, 6)
const EVERY_TICK = "Delay:0s,MinSpawnDelay:1s,MaxSpawnDelay:1s"
const STILL_ZOMBIE = 'SpawnData:{entity:{id:"zombie",NoAI:1b}}'

async function stage({ scene, player, step }: Context, blocks: Record<string, string> = {}, away = 10): Promise<void> {
  await scene.place({ ...box("stone", [32, BOTTOM, 0], [44, BOTTOM, 12]), ...blocks })
  await player.command("time set midnight")
  await player.command(`tp @s ${at(38, FLOOR + away, 6)}`)
  await step(1)
}

const spawner = ({ player }: Context, data: string) => player.command(`setblock ${SPAWNER} spawner{${data}}`)

const count = async ({ server }: Context, kind = "zombie") => (await server.entities(kind)).length

for (const most of [1, 6]) {
  test(`block: a spawner stops at ${most} nearby ${most === 1 ? "zombie" : "zombies"}`, async (context) => {
    const { step, check } = context
    await stage(context)
    await spawner(context, `${STILL_ZOMBIE},${EVERY_TICK},MaxNearbyEntities:${most}s`)
    await step(200)
    check("zombies", await count(context))
  })
}

test("block: a spawner makes up to 4 at once", async (context) => {
  const { step, check } = context
  await stage(context)
  await spawner(context, `${STILL_ZOMBIE},Delay:0s,MinSpawnDelay:1000s,MaxSpawnDelay:1000s,MaxNearbyEntities:100s`)
  await step(100)
  const zombies = await count(context)
  check("from 1 to 4", zombies >= 1 && zombies <= 4)
})

test("block: a spawner waits for a player", async (context) => {
  const { player, step, check } = context
  await stage(context, {}, 20)
  await spawner(context, `${STILL_ZOMBIE},${EVERY_TICK}`)
  await step(50)
  check("far", await count(context))
  check("its delay", await answers(context, [`data get block ${SPAWNER} Delay`]))
  await player.command(`tp @s ${at(38, FLOOR + 10, 6)}`)
  await step(100)
  check("near", (await count(context)) > 0)
})

test("block: a spawner with a fixed Pos", async (context) => {
  const { server, step, check } = context
  await stage(context)
  const [x, y, z] = at(40.5, FLOOR, 8.25).split(" ")
  await spawner(context, `SpawnData:{entity:{id:"zombie",NoAI:1b,Pos:[${x}d,${y}.0d,${z}d]}},${EVERY_TICK}`)
  await step(200)
  check("zombies", (await server.entities("zombie")).map(({ pos }) => pos.join(" ")))
})

const lights = box("glowstone", [35, FLOOR + 3, 3], [41, FLOOR + 3, 9])

test("block: a spawner of zombies in the light", async (context) => {
  const { step, check } = context
  await stage(context, lights)
  await spawner(context, `${STILL_ZOMBIE},${EVERY_TICK}`)
  await step(100)
  check("zombies", await count(context))
})

test("block: a spawner with its own light limits", async (context) => {
  const { step, check } = context
  await stage(context, lights)
  const rules = "custom_spawn_rules:{block_light_limit:{min_inclusive:0,max_inclusive:15},sky_light_limit:{min_inclusive:0,max_inclusive:15}}"
  await spawner(context, `SpawnData:{entity:{id:"zombie",NoAI:1b},${rules}},${EVERY_TICK},MaxNearbyEntities:1s`)
  await step(100)
  check("zombies", await count(context))
})

const FIELDS = [
  "Delay", "MinSpawnDelay", "MaxSpawnDelay", "SpawnCount", "MaxNearbyEntities", "RequiredPlayerRange", "SpawnRange", "SpawnData",
  "SpawnPotentials",
]

const fields = (context: Context) => answers(context, FIELDS.map((name) => `data get block ${SPAWNER} ${name}`))

test("block: a spawn egg on a spawner", async (context) => {
  const { player, step, check } = context
  await stage(context, {}, 30)
  await spawner(context, "")
  await step(1)
  check("a new spawner", await fields(context))
  await player.command(`tp @s ${at(38, FLOOR + 2, 4)}`)
  await player.command(`setblock ${SPAWNER} spawner{RequiredPlayerRange:0s,Delay:50s}`)
  await step(1)
  await player.hold("pig_spawn_egg")
  await player.use(`38 ${FLOOR} 6`)
  await step(1)
  check("after the egg", await fields(context))
})
