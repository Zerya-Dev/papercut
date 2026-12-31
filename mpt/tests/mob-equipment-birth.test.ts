import { type Context, test } from "mpt"
import { CHUNK, overhead, room } from "./data/spawning.ts"

const ZOMBIES = new Set(["zombie", "zombie_villager"])

/** The later the day and the fuller the moon, the more a zombie of this difficulty is born with. */
async function born({ scene, player, server, step, check }: Context, difficulty: string, time: string, times: number): Promise<void> {
  await scene.place(room(3))
  await overhead({ player } as Context)
  await player.command(`difficulty ${difficulty}`)
  await player.command(`time set ${time}`)
  await step(1)
  const { mobs, random } = await server.spawnInChunk(CHUNK, "monster", { seed: "1", times })
  check("zombies", mobs.flatMap(({ time, kind, is_baby, equipment, drop_chances, can_pick_up_loot }) =>
    ZOMBIES.has(kind)
      ? [[time, is_baby ? "baby" : "adult", kind, can_pick_up_loot && "loots", equipment, drop_chances]
        .filter((part) => part !== false && part !== undefined).join(" ")]
      : []))
  check("the source", random)
}

/** Day 64 of the world has a full moon. */
const LATE_FULL_MOON = String(64 * 24000 + 18000)

test("entity: what zombies are born with (hard, late, full moon)", (context) => born(context, "hard", LATE_FULL_MOON, 900))
test("entity: what zombies are born with (hard, first day)", (context) => born(context, "hard", "18000", 900))
test("entity: what zombies are born with (normal, late, full moon)", (context) => born(context, "normal", LATE_FULL_MOON, 400))
test("entity: what zombies are born with (easy, late, full moon)", (context) => born(context, "easy", LATE_FULL_MOON, 200))
