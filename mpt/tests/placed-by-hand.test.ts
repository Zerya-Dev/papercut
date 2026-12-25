import { test } from "mpt"

// Where exactly a click lands, and from how far away.

const acrossX = (side: number, depth: number) => `${side} 0.5 ${depth}`
const acrossZ = (side: number, depth: number) => `${depth} 0.5 ${side}`

const FACING = {
  south: { yaw: 0, behind: ["1 1 0", "south"], ahead: ["1 1 2", "north"], point: acrossX },
  north: { yaw: 180, behind: ["1 1 2", "north"], ahead: ["1 1 0", "south"], point: acrossX },
  west: { yaw: 90, behind: ["2 1 1", "west"], ahead: ["0 1 1", "east"], point: acrossZ },
  east: { yaw: -90, behind: ["0 1 1", "east"], ahead: ["2 1 1", "west"], point: acrossZ },
} as const

for (const [facing, { yaw, behind, ahead, point }] of Object.entries(FACING)) {
  const along = facing === "west" || facing === "east"

  test(`door: hinge follows the clicked point (${facing}, floor)`, async ({ scene, player, step }) => {
    await scene.place({ "1 0 1": "stone" })
    await player.moveTo("-0.5 2 -0.5", { yaw, pitch: 0 })
    await player.hold("oak_door")
    for (const side of [0.5, 0.1, 0.49, 0.51, 0.9]) {
      await player.use("1 0 1", { at: along ? `0.3 1 ${side}` : `${side} 1 0.3` })
      await step()
      await player.break("1 1 1")
      await step()
    }
  })

  for (const [name, [block, face]] of Object.entries({ behind, ahead })) {
    test(`door: hinge follows the clicked point (${facing}, block ${name})`, async ({ scene, player, step }) => {
      await scene.place({ "1 0 1": "stone", [block]: "stone" })
      await player.moveTo("-0.5 2 -0.5", { yaw, pitch: 0 })
      await player.hold("oak_door")
      const depth = face === "south" || face === "east" ? 1 : 0
      for (const side of [0.5, 0.1, 0.49, 0.51, 0.9]) {
        await player.use(block, { face, at: point(side, depth) })
        await step()
        await player.break("1 1 1")
        await step()
      }
    })
  }
}

for (const [face, place, at] of [
  ["north", "1 2 0", (height: number) => `0.5 ${height} 0`],
  ["south", "1 2 2", (height: number) => `0.5 ${height} 1`],
  ["west", "0 2 1", (height: number) => `0 ${height} 0.5`],
  ["east", "2 2 1", (height: number) => `1 ${height} 0.5`],
] as const) {
  test(`trapdoor: on a side face, takes the clicked half (${face})`, async ({ scene, player, step }) => {
    await scene.place({ "1 2 1": "stone" })
    await player.hold("oak_trapdoor")
    for (const height of [0.1, 0.49, 0.5, 0.51, 0.9]) {
      await player.use("1 2 1", { face, at: at(height) })
      await step()
      await player.break(place)
      await step()
    }
  })
}

test("trapdoor: on top or bottom, ignores the clicked point", async ({ scene, player, step }) => {
  await scene.place({ "1 2 1": "stone" })
  await player.hold("oak_trapdoor")
  await player.use("1 2 1", { face: "up", at: "0.1 1 0.9" })
  await player.use("1 2 1", { face: "down", at: "0.9 0 0.1" })
  await step(2)
})

test("player: click reaches almost 6 blocks down from eyes at 1.62", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]" })
  for (const height of [6.39, 6.37, 6.39]) {
    await player.moveTo(`0.5 ${height} 0.5`, { pitch: 90 })
    await player.use("0 1 0")
    await step()
  }
})

test("player: click reaches almost 6 blocks up from eyes at 1.62", async ({ scene, player, step }) => {
  await scene.place({ "0 9 0": "lever[face=ceiling]", "0 10 0": "stone" })
  for (const height of [1.37, 1.39, 1.37]) {
    await player.moveTo(`0.5 ${height} 0.5`, { pitch: -90 })
    await player.use("0 9 0", { face: "down" })
    await step()
  }
})

test("player: block breaking distance from eyes at 1.62", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 14 0": "stone" })
  for (const height of [6.39, 6.37, 5.39, 5.37]) {
    await player.moveTo(`0.5 ${height} 0.5`)
    await player.break("0 14 0")
    await player.break("0 0 0")
    await step()
  }
})

test("observer: facing comes from the player's look, not position", async ({ scene, player, step }) => {
  await scene.place({ "2 2 2": "obsidian" })
  await player.hold("observer")
  for (const height of [0.3, 1.8, 4]) {
    await player.moveTo(`0.5 ${height} 0.5`, { yaw: -45, pitch: 20 })
    await player.use("2 2 2")
    await step()
    await player.break("2 3 2")
    await step()
  }
})
