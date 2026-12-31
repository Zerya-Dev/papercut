import { test } from "mpt"
import { others, watch, STILL, herd, shootHerd, COW, fast, UUID, OWNED } from "./data/projectiles.ts"

for (const [name, data] of [["slow", fast(0.6)], ["fast", fast(2.9)], ["critical", fast(2.9, ",crit:1b")], ["strong", fast(1, ",damage:7d")], ["creeping", fast(0.05)]] as const) {
  test(`entity: an arrow into a cow (${name})`, async (context) => {
    await shootHerd(context, [COW], "arrow", name === "creeping" ? "0.5 1.8 2.9" : "0.5 2 0.5", data)
  })
}

test("entity: an arrow and two cows in a row", async (context) => {
  await shootHerd(context, [["cow", "0.5 1 5.5"], COW], "arrow", "0.5 2 0.5", fast(2.9))
})

for (const level of [2]) {
  test(`entity: a piercing arrow and three cows (${level})`, async (context) => {
    await shootHerd(context, [["cow", "0.5 1 2.5"], ["cow", "0.5 1 4.5"], ["cow", "0.5 1 6.5"]], "arrow", "0.5 2 0.5", fast(2.9, `,PierceLevel:${level}b`), 14)
  })
}

test("entity: two arrows into one cow at once", async (context) => {
  await herd(context, [COW])
  await context.scene.spawn("arrow", "0.3 2 0.5", fast(1.5), { seed: "7" })
  await context.scene.spawn("arrow", "0.7 2 0.5", fast(1.5), { seed: "8" })
  await watch(context, 12)
})

for (const [projectile, target] of [["snowball", "cow"], ["snowball", "blaze"], ["egg", "cow"], ["arrow", "armor_stand"], ["arrow", "enderman"], ["arrow", "iron_golem"], ["ender_pearl", "cow"]] as const) {
  test(`entity: ${projectile} hits ${target}`, async (context) => {
    await shootHerd(context, [[target, "0.5 1 3.5", target === "armor_stand" ? "{}" : STILL]], projectile, "0.5 2 0.5", fast(1.2))
  })
}

test("entity: a burning arrow into a cow", async (context) => {
  await shootHerd(context, [COW], "arrow", "0.5 2 0.5", fast(1.5, ",Fire:2000s"))
})

for (const [name, z] of [["at once", 2.3], ["later", -3.5]] as const) {
  test(`entity: an arrow just beside a cow (${name})`, async (context) => {
    await shootHerd(context, [COW], "arrow", `1.05 2 ${z}`, fast(1.5), 10)
  })
}

for (const [name, x] of [["near", 1.6]] as const) {
  test(`entity: a snowball passes a cow (${name})`, async (context) => {
    await shootHerd(context, [COW], "snowball", `${x - 0.5} 2 -1.5`, fast(1), 10)
  })
}

for (const [name, owner] of [["its shooter", OWNED]] as const) {
  test(`entity: an arrow starts inside ${name}`, async (context) => {
    await shootHerd(context, [["cow", "0.5 1 3.5", `{NoAI:1b,${UUID}}`]], "arrow", "0.5 2 3.5", fast(0.9, owner))
  })
}

test("entity: an arrow comes back to its shooter", async (context) => {
  await shootHerd(context, [["cow", "0.5 1 3.5", `{NoAI:1b,${UUID}}`]], "arrow", "0.5 2 3.5", `{Motion:[0d,0.8d,0d]${OWNED}}`, 40)
})

test("entity: a snowball comes back to its thrower", async (context) => {
  await shootHerd(context, [["cow", "0.5 1 3.5", `{NoAI:1b,${UUID}}`]], "snowball", "0.5 2 3.5", `{Motion:[0d,0.6d,0d]${OWNED}}`, 50)
})

test("entity: a full wall behind a cow", async (context) => {
  await context.scene.place({ "0 1 3": "stone", "0 2 3": "stone" })
  await herd(context, [["cow", "0.5 1 4.5"]])
  await context.scene.spawn("arrow", "0.5 2 0.5", fast(3.5), { seed: "7" })
  await watch(context, 3)
  context.check("all", await others(context.server))
})
