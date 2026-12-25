import { test } from "mpt"

// What players hear, what their clients act out and where they are sent back, for `just events-check`. Alex does everything, Sam only watches.
const two = { players: ["Alex", "Sam"] } as const

for (const base of ["piston", "sticky_piston"]) {
  const row = { "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": `${base}[facing=east]` }

  for (const pulse of [1, 2, 5]) {
    test(`a ${base} moves a block for ${pulse}`, two, async ({ scene, players: { Alex }, step }) => {
      await scene.place({ ...row, "2 1 0": "stone" })
      await Alex.use("0 1 0")
      await step(pulse)
      await Alex.use("0 1 0")
      await step(6)
    })
  }

  test(`a ${base} meets obsidian`, two, async ({ scene, players: { Alex }, step }) => {
    await scene.place({ ...row, "3 1 0": "obsidian" })
    await Alex.use("0 1 0")
    await step(5)
    await Alex.use("0 1 0")
    await step(5)
    await Alex.hold("obsidian")
    await Alex.use("3 1 0", { face: "west" })
    await Alex.use("0 1 0")
    await step(5)
  })

  test(`a ${base} is broken`, two, async ({ scene, players: { Alex }, step }) => {
    const head = `piston_head[facing=east,type=${base === "piston" ? "normal" : "sticky"}]`
    await scene.place({
      "0 0 0": "redstone_block", "0 1 0": `${base}[facing=east,extended=true]`, "1 1 0": head,
      "0 0 2": "redstone_block", "0 1 2": `${base}[facing=east,extended=true]`, "1 1 2": head,
    })
    await Alex.break("0 1 0")
    await step(2)
    await Alex.break("1 1 2")
    await step(2)
  })
}

test("a piston breaks a torch and a door", two, async ({ scene, players: { Alex }, step }) => {
  await scene.place({
    "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": "piston[facing=east]", "2 0 0": "stone", "2 1 0": "redstone_torch",
    "0 0 2": "stone", "0 1 2": "lever[face=floor]", "1 1 2": "piston[facing=east]", "2 0 2": "stone", "2 1 2": "oak_door[half=lower]",
    "2 2 2": "oak_door[half=upper]",
  })
  await Alex.use("0 1 0")
  await step(5)
  await Alex.use("0 1 2")
  await step(5)
})

test("blocks lose their hold", two, async ({ scene, players: { Alex }, step }) => {
  await scene.place({
    "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "stone", "1 1 0": "redstone_torch", "2 0 0": "stone", "2 1 0": "oak_door[half=lower]",
    "2 2 0": "oak_door[half=upper]", "3 0 0": "stone", "3 1 0": "oak_door[half=lower]", "3 2 0": "oak_door[half=upper]", "4 0 0": "stone",
    "4 1 0": "redstone_wire",
  })
  for (const place of ["0 0 0", "1 0 0", "2 0 0", "3 2 0", "4 0 0"]) {
    await Alex.break(place)
    await step(2)
  }
})

test("devices sound when they are used", two, async ({ scene, players: { Alex }, step }) => {
  const devices = [
    "lever[face=floor]", "stone_button[face=floor]", "oak_button[face=floor]", "comparator", "repeater", "oak_trapdoor", "crimson_trapdoor",
    "copper_trapdoor", "oak_fence_gate", "bamboo_fence_gate",
  ]
  const blocks: Record<string, string> = {}
  const places = devices.map((device, i) => {
    const [x, z] = [(i % 4) * 2 - 3, Math.floor(i / 4) * 2]
    blocks[`${x} 0 ${z}`] = "stone"
    blocks[`${x} 1 ${z}`] = device
    return `${x} 1 ${z}`
  })
  await scene.place(blocks)
  for (const place of [...places, ...places]) {
    await Alex.use(place)
    await step(1)
  }
  await step(35)
})

test("doors open by hand and by power", two, async ({ scene, players: { Alex }, step }) => {
  await scene.place({
    "0 0 0": "stone", "0 1 0": "oak_door[half=lower]", "0 2 0": "oak_door[half=upper]", "1 0 0": "stone", "1 1 0": "lever[face=floor]",
    "2 0 0": "stone", "2 1 0": "iron_door[half=lower]", "2 2 0": "iron_door[half=upper]",
  })
  for (const place of ["0 1 0", "0 2 0", "2 1 0", "1 1 0", "1 1 0", "0 1 0", "1 1 0"]) {
    await Alex.use(place)
    await step(2)
  }
})

test("note blocks play with pistons, but not under a block", two, async ({ scene, players: { Alex }, step }) => {
  await scene.place({
    "1 0 1": "stone", "1 1 1": "lever[face=floor]", "0 1 1": "note_block", "2 1 1": "piston[facing=east]", "1 1 0": "note_block[note=20]",
    "1 1 2": "note_block", "1 2 2": "stone",
  })
  for (const place of ["1 1 1", "0 1 1", "1 1 1", "1 1 2", "1 1 0"]) {
    await Alex.use(place)
    await step(3)
  }
})

test("a torch burns out", two, async ({ scene, players: { Alex }, step }) => {
  await scene.place({
    "0 0 0": "stone", "1 0 0": "redstone_wall_torch[facing=east]", "0 1 0": "redstone_wire[east=up,west=side]", "1 1 0": "stone",
    "1 2 0": "redstone_wire[east=side,west=side]", "2 2 0": "stone",
  })
  await Alex.break("2 2 0")
  await step(40)
})

test("sounds and events reach as far as in the game", { ...two, room: "large" }, async ({ scene, players: { Alex, Sam }, step }) => {
  await scene.place({
    "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 1 0": "piston[facing=up]", "0 0 2": "stone", "0 1 2": "lever[face=floor]", "1 1 2": "note_block",
  })
  let at = 0
  // Just inside and just outside of 16, 48 and 64 blocks.
  for (const x of [16.4, 16.6, 17.4, 17.6, 49.4, 49.6, 64.6, 65.4]) {
    while (x - at > 8) {
      at += 8
      await Sam.moveTo(`${at} 1.5 0.5`)
      await step(1)
    }
    at = x
    await Sam.moveTo(`${x} 1.5 0.5`)
    await step(1)
    await Alex.use("0 1 0")
    await step(4)
    await Alex.use("0 1 2")
    await step(1)
    await Alex.use("0 1 2")
    await step(1)
  }
  while (at > 8) {
    at -= 8
    // The last one ends in the piston.
    await Sam.tryMoveTo(`${at} 1.5 0.5`)
    await step(1)
  }
})

test("a player is sent back", two, async ({ scene, players: { Alex }, step }) => {
  await scene.place({ "4 1 0": "stone" })
  await Alex.moveTo("1.5 1 0.5", { yaw: 90, pitch: 10 })
  await step(2)
  await Alex.tryMoveTo("4.5 1 0.5", { yaw: 180, pitch: 20 })
  await Alex.moveTo("1.5 1 0.5", { yaw: 0, pitch: 0 })
  await step(2)
  await Alex.moveTo("2.5 1 0.5", { yaw: 45, pitch: 20 })
  await Alex.tryMoveTo("4.5 1 0.5", { yaw: 390, pitch: 20 })
  await step(2)
  // Without a tick of its own the confirmation counts as a move and makes the next way longer.
  await step(1)
  await Alex.tryMoveTo("12.6 1 0.5", { yaw: 30, pitch: 20 })
  await step(2)
  await Alex.command("tp Alex 3.5 65 1.5 5 6")
  await step(2)
  await Alex.tryMoveTo("16.6 1 0.5", { yaw: 30, pitch: 20 })
  await step(2)
  await Alex.tryMoveTo("16.8 1 0.5", { yaw: 30, pitch: 20 })
  await step(2)
})
