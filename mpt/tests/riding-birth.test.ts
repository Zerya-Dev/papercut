import { type Context, test } from "mpt"
import { answers } from "./data/answers.ts"
import { places, rides } from "./data/riding.ts"
import { BOTTOM, CHUNK, overhead, room } from "./data/spawning.ts"

async function dark({ scene, player, step }: Context): Promise<void> {
  await scene.place(room(3))
  await overhead({ player } as Context)
  await player.command("difficulty hard")
  await player.command("time set 18000")
  await step(1)
}

type Mob = Awaited<ReturnType<Context["server"]["spawnInChunk"]>>["mobs"][number]

const line = (mob: Mob, index: number) =>
  `${index}. time ${mob.time}: ${mob.is_baby ? "baby " : ""}${mob.kind} at ${mob.pos}, yaw ${mob.yaw}${mob.vehicle === undefined ? "" : `, on ${mob.vehicle}`}`

/** Those born at a time in which somebody came with or onto a mount. */
function mounted(mobs: readonly Mob[]): string[] {
  const times = new Set(mobs.filter((mob) => mob.vehicle !== undefined).map((mob) => mob.time))
  return mobs.flatMap((mob, index) => (times.has(mob.time) ? [line(mob, index)] : []))
}

/** Not every server has every mob yet. Those who are born are all in "mobs". */
const KINDS = ["zombie", "chicken"]

/** The mobs stay, and one tick of the world shows their numbers, their order and what a client is told. */
async function born(context: Context, seed: string, times: number): Promise<void> {
  const { server, player, step, check } = context
  await dark(context)
  const { mobs, random } = await server.spawnInChunk(CHUNK, "monster", { seed, times, keep: true })
  check("mobs", mobs.map(line))
  check("the source", random)
  await step(1)
  check("inside", (await places(context, KINDS)).map((mob) => mob.replace(/ yaw \S+| body \S+/g, "")))
  check("seen", rides(player).filter((probe: any) => probe.change === "passengers" && probe.entity.startsWith("chicken")))
}

test("riding: a jockey is born with a new chicken", (context) => born(context, "29", 11))
test("riding: two jockeys are born in one group", (context) => born(context, "123", 7))
test("riding: a skeleton is born on a spider", (context) => born(context, "105", 16))

for (const seed of ["1", "2", "3"]) {
  test(`riding: who is born riding in many groups, seed ${seed}`, { timeout: 60_000 }, async (context) => {
    const { server, check } = context
    await dark(context)
    const { mobs, random } = await server.spawnInChunk(CHUNK, "monster", { seed, times: 600 })
    check("mounted", mounted(mobs))
    check("born", mobs.length)
    check("the source", random)
  })
}

/** A young zombie looks for a free chicken near it only as it is born. */
for (const [seed, times] of [["59", 11]] as const) {
  test(`riding: a young zombie is born onto a chicken that was there, seed ${seed}`, async (context) => {
    const { scene, server, step, check } = context
    await dark(context)
    for (let x = 49; x <= 61; x += 4) {
      for (let z = 49; z <= 61; z += 4) await scene.spawn("chicken", `${x}.5 ${BOTTOM + 1} ${z}.5`, "{NoAI:1b}", { seed: "1" })
    }
    const { mobs, random } = await server.spawnInChunk(CHUNK, "monster", { seed, times, keep: true })
    check("mobs", mobs.map(line))
    check("the source", random)
    await step(1)
    const inside = await places(context)
    check("riding", inside.filter((mob) => mob.includes(" on ")).map((mob) => mob.replace(/ yaw \S+| body \S+/g, "")))
    check("jockeys", await answers(context, ["execute as @e[type=chicken] run data get entity @s IsChickenJockey"]))
  })
}
