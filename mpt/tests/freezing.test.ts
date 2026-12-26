import { test, type Context } from "mpt"
import { bends, flames, hits, sounds, survive } from "./data/condition.ts"

const START = "0.5 1 0.5"
const SNOW = "3.5 1 0.5"
const drift = { "3 1 0": "powder_snow", "3 2 0": "powder_snow" }

function report({ player, check }: Pick<Context, "player" | "check">, entity?: string): void {
  check("frost", bends(player, "frost", entity))
  check("hits", hits(player, entity))
  check("sounds", sounds(player, /freeze|extinguish/))
}

for (const [name, before, gear] of [
  ["survival", "", ""], ["leather boots", "", "leather_boots"], ["creative", "gamemode creative", ""], ["freeze_damage off", "gamerule freeze_damage false", ""],
] as const) {
  test(`player: freezes in powder snow and thaws (${name})`, async (context) => {
    const { scene, player, step } = context
    await scene.floor("stone", { size: 11 })
    await scene.place(drift)
    if (gear) await player.give(gear, 1, { slot: "armor.feet" })
    await survive(player, step, START)
    if (before) await player.command(before)
    await step(1)
    await player.moveTo(SNOW, { ground: true })
    await step(210)
    // The server takes a player back who leaves powder snow faster than it lets him.
    await player.command("fill 4 65 1 4 66 1 air")
    await step(80)
    report(context)
  })
}

for (const type of ["cow", "polar_bear", "skeleton", "blaze", "strider"] as const) {
  test(`mob: freezes in powder snow (${type})`, async (context) => {
    const { scene, step } = context
    await scene.floor("stone", { size: 11 })
    await scene.place(drift)
    const mob = await scene.spawn(type, "3.5 1 0.5", "{NoAI:1b,TicksFrozen:120}")
    await step(90)
    report(context, mob)
  })
}

for (const [name, mode] of [["survival", "survival"], ["creative", "creative"]] as const) {
  test(`player: burns in powder snow (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("netherrack", { size: 11 })
    await scene.place({ ...drift, "0 0 3": "lava", "0 -1 3": "stone" })
    await survive(player, step, START)
    await player.command(`gamemode ${mode}`)
    await player.moveTo("0.5 0.5 3.5")
    await step(1)
    await player.moveTo(SNOW, { ground: true })
    await step(10)
    check("the snow", [player.block("3 1 0"), player.block("3 2 0")])
    check("flames", flames(player))
    report(context)
  })
}

for (const [name, rule, data] of [["burning cow", "true", "Fire:200s"], ["burning cow, mob_griefing off", "false", "Fire:200s"], ["cold cow", "true", "Fire:0s"]] as const) {
  test(`mob: comes into powder snow (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 11 })
    await scene.place({ "3 1 0": "powder_snow" })
    await player.command(`gamerule mob_griefing ${rule}`)
    await scene.spawn("cow", "3.5 1 0.5", `{NoAI:1b,${data}}`)
    await step(5)
    check("the snow", player.block("3 1 0"))
    check("flames", flames(player, "cow"))
    report(context, "cow")
  })
}

const look = { yaw: -90, pitch: 30 }

for (const [name, mode] of [["survival", "survival"], ["creative", "creative"]] as const) {
  test(`bucket: takes and puts powder snow (${name})`, { players: ["Alice", "Bob"] }, async ({ scene, players: { Alice, Bob }, step, check }) => {
    await scene.floor("stone", { size: 11 })
    await scene.place({ "2 1 0": "powder_snow" })
    await Bob.moveTo("0.5 1 3.5")
    await Alice.give("bucket", 1, { slot: "hotbar.0" })
    await Alice.command(`gamemode ${mode}`)
    await Alice.moveTo(START, { ...look, ground: true })
    await step(2)
    await Alice.useAhead(4)
    await step(2)
    check("after taking", [Alice.block("2 1 0"), Alice.inventory])
    if (mode === "creative") await Alice.select(1)
    await Alice.use("2 0 0", { face: "up" })
    await step(2)
    check("after putting", [Alice.block("2 1 0"), Alice.inventory])
    for (const player of [Alice, Bob]) {
      check(`${player.name} hears`, sounds(player, /bucket|powder/))
      check(`${player.name} sees`, player.saw("effect"))
    }
  })
}

for (const [name, item, block] of [
  ["snow into an empty one", "powder_snow_bucket", "cauldron"], ["snow into water", "powder_snow_bucket", "water_cauldron[level=1]"],
  ["snow into lava", "powder_snow_bucket", "lava_cauldron"], ["out of a full one", "bucket", "powder_snow_cauldron[level=3]"],
  ["out of a half full one", "bucket", "powder_snow_cauldron[level=2]"],
] as const) {
  test(`cauldron: powder snow and buckets (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 11 })
    await scene.place({ "2 1 0": block })
    await player.command("gamemode survival")
    await player.moveTo(START, { ground: true })
    await player.give(item, 1, { slot: "hotbar.0" })
    await step(1)
    await player.use("2 1 0", { face: "up" })
    await step(2)
    check("the cauldron", player.block("2 1 0"))
    check("the bag", player.inventory)
    check("sounds", sounds(player, /bucket/))
  })
}
