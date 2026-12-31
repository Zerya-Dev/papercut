import { type Context, test } from "mpt"
import { arena, summon } from "./data/explosions.ts"

/** TNT spares nothing that lies or hangs, also with `mob_griefing` off. */
async function beside(context: Context, type: string, pos: string, data: string, griefing: boolean, blocks: Record<string, string> = {}): Promise<void> {
  await arena(context, blocks)
  await context.step(2)
  await context.player.command(`gamerule mob_griefing ${griefing}`)
  await context.step()
  await context.scene.spawn(type, pos, data)
  await context.step(2)
  context.check("before", (await context.server.entities(type)).length)
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
  await context.step(2)
  const left = (await context.server.entities(type)).map((e) => `${e.health ?? "-"} at ${e.pos.join(" ")} going ${e.velocity?.join(" ")}`)
  context.check("left", left)
}

const ITEM = (id: string) => `{Item:{id:"${id}",count:1},PickupDelay:32767s}`

for (const griefing of [true, false]) {
  const rule = griefing ? "on" : "off"
  test(`explosions: a dropped item 3 blocks from TNT, mob_griefing ${rule}`, (context) =>
    beside(context, "item", "3.5 1 0.5", ITEM("dirt"), griefing))
  test(`explosions: a dropped item far from TNT, mob_griefing ${rule}`, (context) =>
    beside(context, "item", "7.9 1 0.5", ITEM("dirt"), griefing))
  test(`explosions: an armour stand beside TNT, mob_griefing ${rule}`, (context) =>
    beside(context, "armor_stand", "3.5 1 0.5", "{}", griefing))
  test(`explosions: a painting beside TNT, mob_griefing ${rule}`, (context) =>
    beside(context, "painting", "3 2 0", `{facing:4b,variant:"minecraft:kebab"}`, griefing, { "3 2 1": "obsidian" }))
}

test("explosions: a nether star beside TNT", (context) => beside(context, "item", "3.5 1 0.5", ITEM("nether_star"), true))
