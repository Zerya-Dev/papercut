import { test } from "mpt"

// Where bamboo and spikes stand in their cell depends on its x and z, so these tests look at many cells.

const SIDE = 5
const GRID = Array.from({ length: SIDE * SIDE }, (_, index): [number, number] => [(index % SIDE) * 3 - 6, Math.floor(index / SIDE) * 3 - 6])

/** A spike is wide enough for everything that falls on its middle, so there the diamonds fall beside it. */
for (const [name, block, floor, aside] of [
  ["bamboo", "bamboo", "dirt", 0], ["spikes", "pointed_dripstone[vertical_direction=up,thickness=tip]", "stone", 0.28],
] as const) {
  test(`collision: diamonds fall on ${name}`, async ({ scene, server, step, check }) => {
    await scene.place(Object.fromEntries(GRID.flatMap(([x, z]) => [[`${x} 0 ${z}`, floor], [`${x} 1 ${z}`, block]])))
    for (const [x, z] of GRID) await scene.spawn("item", `${x + 0.5 + aside} 3 ${z + 0.5}`, '{Item:{id:"diamond",count:1},PickupDelay:32767}')
    await step(20)
    check("places", (await server.entities("item")).map(({ pos }) => pos))
  })
}

test("support: torches stand on few bamboos", async ({ scene, player, step, check }) => {
  const field = Array.from({ length: 400 }, (_, index) => [index % 20 - 10, Math.floor(index / 20) - 10])
  await scene.place(Object.fromEntries(field.flatMap(([x, z]) => [[`${x} 0 ${z}`, "dirt"], [`${x} 1 ${z}`, "bamboo"], [`${x} 2 ${z}`, "torch"]])))
  // Another bamboo below a torch makes it look whether it still stands.
  await player.command("fill -9 65 -9 10 65 10 bamboo[age=1]")
  await step(2)
  check("torches", field.filter(([x, z]) => player.block(`${x} 2 ${z}`) === "torch").map(([x, z]) => `${x} ${z}`))
})
