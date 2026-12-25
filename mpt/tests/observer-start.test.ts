import { test } from "mpt"

// Whether an observer that has just appeared pulses without an update from the block in front of it.

const FACES = { up: "0 1 0", down: "0 -1 0", north: "0 0 -1", south: "0 0 1", west: "-1 0 0", east: "1 0 0" } as const

const beside = (place: string, way: string) => {
  const [a, b] = [place, way].map((text) => text.split(" ").map(Number))
  return a!.map((value, axis) => value + b![axis]!).join(" ")
}

/** Commands count from the corner of the world, scenes from their own. */
const inWorld = (place: string) => beside(place, "1 64 1")

for (const [facing, way] of Object.entries(FACES)) {
  test(`observer: setblock, facing air, stone and observer (${facing})`, async ({ scene, player, step }) => {
    const places = ["1 2 1", "4 2 1", "1 2 5"]
    await scene.place({
      [beside(places[1]!, way)]: "stone",
      [beside(places[2]!, way)]: `observer[facing=${facing}]`,
    })
    for (const place of places) await player.command(`setblock ${inWorld(place)} observer[facing=${facing}]`)
    await step(8)
  })
}

test("observer: setblock, face to face with another observer", async ({ scene, player, step }) => {
  await scene.place({ "0 1 1": "observer[facing=west]", "-1 1 1": "stone" })
  await player.command("setblock 0 65 2 observer[facing=east]")
  await step(12)
})

test("observer: setblock over an observer, other facing or powered", async ({ scene, player, step }) => {
  await scene.place({ "0 1 0": "observer[facing=west]", "0 1 3": "observer[facing=west,powered=true]", "0 1 6": "observer[facing=west]" })
  await player.command(`setblock ${inWorld("0 1 0")} observer[facing=east]`)
  await player.command(`setblock ${inWorld("0 1 3")} observer[facing=east]`)
  await player.command(`setblock ${inWorld("0 1 6")} observer[facing=west,powered=true]`)
  await step(10)
})

test("observer: setblock over an observer during its pulse", async ({ scene, player, step }) => {
  await scene.place({ "0 1 0": "stone", "1 1 0": "observer[facing=west]", "2 1 0": "redstone_lamp" })
  await player.break("0 1 0")
  await step(1)
  await player.command(`setblock ${inWorld("1 1 0")} observer[facing=up]`)
  await step(2)
  await player.command(`setblock ${inWorld("1 1 0")} observer[facing=north]`)
  await step(8)
})

test("observer: setblock with the state it already has", async ({ scene, player, step }) => {
  await scene.place({ "0 1 0": "observer[facing=west]", "0 1 3": "observer[facing=west]" })
  await player.command(`setblock ${inWorld("0 1 0")} observer[facing=west]`)
  await player.command(`setblock ${inWorld("0 1 3")} observer[facing=west] keep`)
  await step(8)
})

test("observer: setblock with powered=true", async ({ player, step }) => {
  await player.command(`setblock ${inWorld("0 1 0")} observer[facing=west,powered=true]`)
  await step(8)
})

test("observer: setblock in destroy mode", async ({ scene, player, step }) => {
  await scene.place({ "0 1 0": "stone", "2 1 0": "observer[facing=up]" })
  await player.command(`setblock ${inWorld("0 1 0")} observer[facing=west] destroy`)
  await player.command(`setblock ${inWorld("2 1 0")} observer[facing=up] destroy`)
  await step(8)
})

test("observer: a new observer inherits the old scheduled tick", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "3 0 0": "stone" })
  await player.hold("observer")
  await player.command(`setblock ${inWorld("0 1 0")} observer[facing=west]`)
  await step(1)
  await player.command(`setblock ${inWorld("0 1 0")} air`)
  for (const on of ["0 0 0", "3 0 0"]) await player.use(on)
  await step(8)
})

test("observer: setblock of stone beside and in front of it", async ({ scene, player, step }) => {
  await scene.place({ "0 1 1": "observer[facing=west]" })
  await player.command(`setblock ${inWorld("1 1 1")} stone`)
  await player.command(`setblock ${inWorld("0 2 1")} stone`)
  await step(4)
  await player.command(`setblock ${inWorld("-1 1 1")} stone`)
  await step(8)
})

for (const [facing, look] of Object.entries({ west: { yaw: 90, pitch: 0 }, up: { yaw: 0, pitch: -80 }, down: { yaw: 0, pitch: 80 } })) {
  test(`observer: placed by a player, start pulse (${facing})`, async ({ scene, player, step }) => {
    const way = FACES[facing as keyof typeof FACES]
    await scene.place({
      "1 1 0": "stone", "1 1 4": "stone", "1 1 2": "stone",
      [beside("1 2 4", way)]: facing === "down" ? "stone" : "observer[facing=west]",
      ...(facing === "down" ? {} : { [beside("1 2 2", way)]: "stone" }),
    })
    await player.hold("observer")
    await player.moveTo("3.5 2 2.5", look)
    await step(1)
    for (const on of ["1 1 0", "1 1 2", "1 1 4"]) await player.use(on)
    await step(8)
  })
}

test("observer: placed by a player face to face with another", async ({ scene, player, step }) => {
  await scene.place({ "0 1 1": "observer[facing=west]", "-1 0 1": "stone" })
  await player.hold("observer")
  await player.moveTo("-2.5 1 1.5", { yaw: -90 })
  await step(1)
  await player.use("-1 0 1")
  await step(12)
})

for (const [facing, front] of [["west", "air"], ["east", "obsidian"], ["up", "observer[facing=up]"], ["south", "obsidian"], ["east", "observer[facing=west]"]] as const) {
  test(`observer: moved by a piston (${facing}, to ${front})`, async ({ scene, player, step }) => {
    const ahead = beside("3 1 1", FACES[facing])
    await scene.place({
      "0 0 1": "stone", "0 1 1": "lever[face=floor]", "1 1 1": "sticky_piston[facing=east]", "2 1 1": `observer[facing=${facing}]`,
      ...(front === "air" ? {} : { [ahead]: front }),
    })
    await player.use("0 1 1")
    await step(12)
    await player.use("0 1 1")
    await step(12)
  })
}
