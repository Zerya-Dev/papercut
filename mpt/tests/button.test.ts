import { test } from "mpt"

for (const [button, ticks] of [["stone_button", 20], ["oak_button", 30]] as const) {
  test(`button: pulse length, not extended by a second press (${button.replace("_button", "")})`, async ({ scene, player, step }) => {
    await scene.place({ "0 0 0": "stone", "0 1 0": `${button}[face=floor]`, "1 0 0": "redstone_lamp" })
    await player.use("0 1 0")
    await step(ticks / 2)
    await player.use("0 1 0")
    await step(ticks + 5)
    await player.use("0 1 0")
    await step(3)
  })
}

for (const [face, button, state, lamp, beside] of [
  ["wall", "0 1 1", "face=wall,facing=west", "2 1 1", "0 0 1"],
  ["ceiling", "1 0 1", "face=ceiling,facing=west", "1 2 1", "1 0 0"],
] as const) {
  test(`button: powers its block and its own neighbours (${face})`, async ({ scene, player, step }) => {
    await scene.place({ "1 1 1": "stone", [button]: `stone_button[${state}]`, [lamp]: "redstone_lamp", [beside]: "redstone_lamp" })
    await player.use(button)
    await step(28)
  })
}

test("button: breaking it or its block while pressed cuts power", async ({ scene, player, step }) => {
  await scene.place({
    "0 0 0": "stone",
    "0 1 0": "stone_button[face=floor]",
    "1 0 0": "redstone_lamp",
    "0 0 3": "stone",
    "0 1 3": "stone_button[face=floor]",
    "0 1 4": "redstone_lamp",
  })
  await player.use("0 1 0")
  await player.use("0 1 3")
  await step(5)
  await player.break("0 1 0")
  await player.break("0 0 3")
  await step(30)
})

test("button: a replaced button releases on the old one's timer", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "stone_button[face=floor]" })
  await player.use("0 1 0")
  await step(10)
  await player.break("0 1 0")
  await player.hold("stone_button")
  await player.use("0 0 0")
  await step(2)
  await player.use("0 1 0")
  await step(35)
})

test("button: placement follows the clicked face", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 3 0": "stone" })
  await player.hold("oak_button")
  await player.use("0 0 0", { face: "up" })
  await player.use("0 0 0", { face: "east" })
  await player.use("0 3 0", { face: "down" })
  await step(2)
  await player.break("0 0 0")
  await step(2)
})
