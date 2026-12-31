import { type Context, test } from "mpt"
import { field, news } from "./data/creeper.ts"
import { night } from "./data/mobs.ts"
import { box } from "./data/spawning.ts"

interface Meeting {
  /** What it is afraid of, or not. */
  animal?: "cat" | "ocelot" | "pig"
  from?: string
  blocks?: Record<string, string>
  player?: number
  seed?: string
  ticks?: number
}

/** A creeper at 0.5 1 0.5 and an animal that does not move, five blocks east of it. */
async function meet(context: Context, { animal = "cat", from = "5.5 1 0.5", blocks = {}, player: at, seed = "1", ticks = 60 }: Meeting): Promise<void> {
  const { scene, player, step, check, server } = context
  await field(context, blocks)
  await night(context)
  await server.worldRandom("41")
  if (at !== undefined) await player.command("gamemode survival")
  await player.moveTo(at === undefined ? "-7.5 1 -5.5" : `${0.5 - at} 1 0.5`, { yaw: -90, pitch: 0, ground: true })
  await scene.spawn(animal, from, "{NoAI:1b}", { seed: "2" })
  await scene.spawn("creeper", "0.5 1 0.5", "{}", { seed })
  const seen: string[] = []
  for (let tick = 1; tick <= ticks; tick++) {
    await step(1)
    const [creeper] = await server.entities("creeper")
    if (!creeper) {
      seen.push(`${tick} gone`)
      continue
    }
    const goals = creeper.goals!.filter((goal) => goal === "avoid" || goal === "swell")
    seen.push(`${tick} ${creeper.pos.join(" ")} [${goals.join(" ")}] swell ${creeper.swell} source ${creeper.random}`)
  }
  check("the creeper", seen)
  if (at !== undefined) check("what the player is sent", news(player).filter((probe) => !JSON.stringify(probe).includes('"velocity"')))
}

for (const seed of ["1", "2"]) {
  test(`creeper: flees from a cat it sees, seed ${seed}`, (context) => meet(context, { seed }))
}

test("creeper: flees from an ocelot", (context) => meet(context, { animal: "ocelot" }))

test("creeper: a pig does not scare it", (context) => meet(context, { animal: "pig" }))

test("creeper: a cat behind glass", (context) => meet(context, { blocks: box("glass", [3, 1, -6], [3, 3, 6]) }))

for (const player of [2, 10]) {
  test(`creeper: a cat and a player ${player} blocks away`, (context) => meet(context, { player, ticks: 70 }))
}
