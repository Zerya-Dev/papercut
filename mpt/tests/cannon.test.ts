import { test } from "mpt"

// One lever fires three charges into water and, through repeaters, a shot in front of them. The shot flies against a row of TNT.
test("cannon: hits a row of tnt", async ({ scene, player, server, step, check }) => {
  const blocks: Record<string, string> = {}
  for (let x = 0; x <= 14; x++) for (let z = -2; z <= 2; z++) blocks[`${x} 0 ${z}`] = "obsidian"
  for (let x = 0; x <= 4; x++) for (const z of [-1, 1]) blocks[`${x} 1 ${z}`] = "obsidian"
  const DUST = "redstone_wire[east=side,west=side,north=none,south=none]"
  await scene.place({
    ...blocks, "0 1 0": "obsidian", "1 1 0": "water", "4 1 0": "stone_slab",
    "1 2 -1": "dispenser[facing=south]", "2 2 -1": "dispenser[facing=south]", "3 2 -1": "dispenser[facing=south]",
    "4 2 1": "dispenser[facing=north]",
    "1 3 -1": DUST, "2 3 -1": DUST, "3 3 -1": DUST, "0 2 -1": "obsidian", "0 3 -1": "lever[face=floor,facing=east,powered=false]",
    "0 2 0": "obsidian", "0 2 1": "obsidian", "1 2 1": "obsidian", "2 2 1": "obsidian", "3 2 1": "obsidian",
    "0 3 0": "redstone_wire[north=side,south=side,east=none,west=none]", "0 3 1": "redstone_wire[north=side,east=side,south=none,west=none]",
    "1 3 1": "repeater[facing=west,delay=4]", "2 3 1": "repeater[facing=west,delay=4]", "3 3 1": "repeater[facing=west,delay=4]", "4 3 1": DUST,
    "12 1 1": "cobblestone", "12 1 -1": "oak_planks", "13 2 0": "glass", "11 1 0": "tnt", "12 1 0": "tnt", "13 1 0": "tnt",
  })
  for (const at of ["2 66 0", "3 66 0", "4 66 0", "5 66 2"]) await player.command(`item replace block ${at} container.0 with tnt 1`)
  await step(8)
  await player.use("0 3 -1")
  await step(1)
  await player.command("gamemode spectator")
  await server.spawnInChunk([0, 0], "monster", { seed: "42", times: 1 })
  const seen = []
  for (let tick = 0; tick < 150; tick++) {
    await step(1)
    for (const { pos, velocity, ground, age } of await server.entities("tnt")) seen.push({ tick, pos, velocity, ground, age })
  }
  check("the tnt", seen)
  check("the items", (await server.entities("item")).map(({ pos, velocity }) => ({ pos, velocity })))
})
