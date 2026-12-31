import { type Context, test } from "mpt"
import { sorted } from "./data/answers.ts"
import { arena, primed, stand, summon } from "./data/explosions.ts"
import { at } from "./data/spawning.ts"

const TNT = { "0 1 0": "tnt" }

async function without(context: Context, blocks: Record<string, string>, held?: string): Promise<void> {
  await arena(context, blocks)
  await context.step(2)
  await context.player.command("gamerule tnt_explodes false")
  await context.step()
  await stand(context.player, -2.5)
  if (held) await context.player.hold(held)
  await context.step(2)
}

async function after(context: Context, ticks = 6): Promise<void> {
  await context.step(ticks)
  context.check("primed", await primed(context))
  context.check("messages", context.player.messageKeys().slice(-2))
}

const redstone = (context: Context, x: number, y: number, z: number) => context.player.command(`setblock ${at(x, y, z)} redstone_block`)

test("explosions: with tnt_explodes off a lever does not light TNT", async (context) => {
  await without(context, { ...TNT, "-1 1 0": "lever[face=floor,facing=east]" })
  await context.player.use("-1 1 0")
  await after(context)
})

for (const item of ["flint_and_steel", "fire_charge"]) {
  test(`explosions: with tnt_explodes off ${item} does not light TNT`, async (context) => {
    await without(context, TNT, item)
    await context.player.use("0 1 0")
    await after(context)
    context.check("held", context.player.inventory)
  })
}

test("explosions: with tnt_explodes off a redstone block beside TNT does not light it", async (context) => {
  await without(context, TNT)
  await redstone(context, 1, 1, 0)
  await after(context)
})

test("explosions: with tnt_explodes off TNT placed beside a redstone block stays", async (context) => {
  await without(context, { "1 1 0": "redstone_block" }, "tnt")
  await context.player.use("0 0 0")
  await after(context)
})

for (const item of ["flint_and_steel", "tnt"]) {
  test(`explosions: with tnt_explodes off a dispenser with ${item} beside TNT`, async (context) => {
    await without(context, { ...TNT, "-1 1 0": "dispenser[facing=east]", ...(item === "tnt" && { "0 1 0": "air" }) })
    await context.player.command(`item replace block ${at(-1, 1, 0)} container.0 with ${item}`)
    await context.step()
    await redstone(context, -1, 2, 0)
    await after(context, 8)
    await context.player.command(`data get block ${at(-1, 1, 0)} Items`)
    await context.step()
    context.check("in the dispenser", sorted(context.player.messages().at(-1)!.replace(/.*data: /, "")))
  })
}

test("explosions: with tnt_explodes off unstable TNT that is broken is only broken", async (context) => {
  await without(context, { "0 1 0": "tnt[unstable=true]" })
  await context.player.command("gamemode survival")
  await context.step()
  await context.player.break("0 1 0")
  await after(context)
})

test("explosions: with tnt_explodes off primed TNT is gone at the end of its fuse", async (context) => {
  await without(context, TNT)
  await summon(context, 3.5, 1, 0.5, "{fuse:3}")
  await context.step(2)
  context.check("before", await primed(context))
  await context.step(2)
  context.check("after", await primed(context))
  context.check("explosions", context.player.saw("effect").filter((probe) => probe.effect === "explosion"))
})

test("explosions: breaking stable TNT leaves it unlit", async (context) => {
  await arena(context, TNT)
  await context.step(2)
  await context.player.command("gamemode survival")
  await stand(context.player, -2.5)
  await context.step(2)
  await context.player.break("0 1 0")
  await after(context)
})
