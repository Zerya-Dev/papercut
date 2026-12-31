import { type Player, test } from "mpt"
import { type Blocks, basin, strip, there } from "./data/vehicles.ts"
import { data, rides, sounds, tp } from "./data/riding.ts"

type Scene = { place(blocks: Blocks): Promise<void>; spawn(type: string, place: string, data?: string): Promise<unknown> }
type Where = readonly [number, number, number]

/** A pool from x 2 to 9, then a shore of `land` whose top is one block over the floor of the pool plus its depth. */
function lake(land = "stone"): Blocks {
  return {
    ...basin([2, 2], [16, 8]),
    ...strip(land, [10, 2], [16, 8], 1),
    ...strip(land, [10, 2], [16, 8], 2),
  }
}

/** What another client, or the steering one, learns about the boats. */
const view = (player: Player) =>
  player.saw("entity").flatMap((probe: any) => {
    const { pos, yaw, pitch: _p, head: _h, velocity: _v, steps: _s, ...rest } = probe
    if (!/_(boat|raft)\b/.test(probe.entity) && probe.change !== "put-back") return []
    return [{ ...rest, ...(pos && { pos }), ...(yaw !== undefined && { yaw }) }]
  })

const where = (server: any) => there(server)

/** Waits until the boat rests, then `who` gets in. */
async function board(context: { scene: Scene; player: Player; step: (ticks: number) => Promise<void> }, kind = "oak_boat", at: Where = [4.5, 3, 5.5]) {
  await context.scene.spawn(kind, at.join(" "))
  await context.step(30)
  await tp(context.player, at[0], 4, at[2] - 2)
  await context.step(1)
  await context.player.interact(kind)
  await context.step(2)
}

const players = { players: ["Tester", "Other"] }

/** Drives along `way`, one place each tick, and tells after each where the server has everything. */
async function row(player: Player, server: any, step: (ticks: number) => Promise<void>, way: readonly Where[], look: { yaw?: number; ground?: boolean } = {}) {
  const seen: string[] = []
  for (const [index, place] of way.entries()) {
    await player.drive(place.join(" "), { yaw: -90, pitch: 0, ground: false, ...look })
    await step(1)
    for (const line of await where(server)) seen.push(`${index}: ${line}`)
  }
  return seen
}

const line = (from: Where, by: Where, count: number): Where[] =>
  Array.from({ length: count }, (_, i) => from.map((n, axis) => n + by[axis]! * (i + 1)) as unknown as Where)

test("boat: rowed over water", players, async ({ scene, players: { Tester, Other }, server, step, check }) => {
  await scene.place(lake())
  await board({ scene, player: Tester, step })
  await Tester.paddle(true, true)
  check("the way", await row(Tester, server, step, line([4.5, 2.9, 5.5], [0.35, 0, 0], 10)))
  await Tester.paddle(false, false)
  await step(3)
  check("after", await where(server))
  check("the rower", view(Tester))
  check("another sees", view(Other))
  check("another hears", sounds(Other))
})

for (const [left, right] of [[true, false]] as const) {
  test(`boat: one paddle (${left ? "left" : "right"})`, players, async ({ scene, players: { Tester, Other }, server, step, check }) => {
    await scene.place(lake())
    await board({ scene, player: Tester, step })
    await Tester.paddle(left, right)
    const seen: string[] = []
    for (let tick = 0; tick < 20; tick++) {
      await step(1)
      seen.push(...sounds(Other).map((sound) => `${tick}: ${sound}`))
    }
    check("heard", sounds(Other))
    check("seen", view(Other))
    check("there", await where(server))
  })
}

for (const land of ["stone"]) {
  test(`boat: rowed onto land (${land})`, players, async ({ scene, players: { Tester, Other }, server, step, check }) => {
    await scene.place(lake(land))
    await board({ scene, player: Tester, step }, "oak_boat", [7.5, 3, 5.5])
    await Tester.paddle(true, true)
    check("up", await row(Tester, server, step, [[8.5, 2.9, 5.5], [9, 3, 5.5], [10, 3, 5.5]]))
    check("along", await row(Tester, server, step, line([10, 3, 5.5], [0.8, 0, 0], 6), { ground: true }))
    check("the rower", view(Tester))
    check("another sees", view(Other))
  })
}

for (const [name, far] of [["just near enough", 9.99], ["just too far", 10.01]] as const) {
  test(`boat: one step of the client (${name})`, players, async ({ scene, players: { Tester, Other }, server, step, check }) => {
    await scene.place(basin([2, 2], [18, 8]))
    await board({ scene, player: Tester, step })
    check("the way", await row(Tester, server, step, [[4.5 + far, 2.9, 5.5]]))
    check("the rower", view(Tester))
    check("another sees", view(Other))
  })
}

test("boat: two steps in one tick that are too far together", async ({ scene, player, server, step, check }) => {
  await scene.place(basin([2, 2], [18, 8]))
  await board({ scene, player, step })
  await player.drive("10.5 2.9 5.5", { yaw: -90, pitch: 0 })
  await player.drive("16.5 2.9 5.5", { yaw: -90, pitch: 0 })
  await step(1)
  check("there", await where(server))
  check("the rower", view(player))
  check("then from where it is", await row(player, server, step, [[11, 2.9, 5.5]]))
})

for (const [name, to] of [["straight into it", [12.5, 2.9, 5.5]], ["a little into it", [9.4, 2.9, 5.5]], ["up to it", [9.3, 2.9, 5.5]]] as const) {
  test(`boat: rowed against a wall (${name})`, players, async ({ scene, players: { Tester, Other }, server, step, check }) => {
    await scene.place({ ...basin([2, 2], [18, 8]), "10 1 5": "stone", "10 2 5": "stone", "10 3 5": "stone" })
    await board({ scene, player: Tester, step }, "oak_boat", [7.5, 3, 5.5])
    check("the way", await row(Tester, server, step, [to as Where]))
    check("the rower", view(Tester))
    check("another sees", view(Other))
  })
}

test("boat: two in it, only the first steers", players, async ({ scene, players: { Tester, Other }, server, step, check }) => {
  await scene.place(lake())
  await board({ scene, player: Tester, step })
  await tp(Other, 4.5, 4, 7.5)
  await step(1)
  await Other.interact("oak_boat")
  await step(2)
  await Other.paddle(true, true)
  check("the second", await row(Other, server, step, line([4.5, 2.9, 5.5], [0, 0, 0.5], 3)))
  check("the first", await row(Tester, server, step, line([4.5, 2.9, 5.5], [0.5, 0, 0], 3)))
  await Tester.sneak()
  await step(3)
  await Tester.sneak(false)
  check("first gone", await where(server))
  check("the second now", await row(Other, server, step, line([6, 2.9, 5.5], [0, 0, 0.5], 3)))
  // The reset of vanilla between scenes shows players to each other some ticks late.
  check("seen", [Tester, Other].map((one) => rides(one).filter((probe: any) => probe.type !== "player")))
})

for (const [name, at] of [["over water", [6.5, 2.9, 5.5]], ["on land", [13, 3, 5.5]]] as const) {
  test(`boat: left while it moves (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.place(lake())
    await board({ scene, player, step }, "oak_boat", [at[0] > 9 ? 8.5 : at[0] - 1, 3, 5.5])
    await player.paddle(true, true)
    await row(player, server, step, [[at[0] - 0.4, at[1], at[2]], at as Where])
    await player.sneak()
    await step(1)
    check("at once", await where(server))
    await step(10)
    check("later", await where(server))
    check("the player", await data({ player, step } as never, "Tester", "Pos"))
    check("seen", rides(player))
  })
}

test("boat: who does not sit in it cannot steer it", async ({ scene, player, server, step, check }) => {
  await scene.place(lake())
  await scene.spawn("oak_boat", "4.5 3 5.5")
  await step(30)
  await player.paddle(true, true)
  check("the way", await row(player, server, step, [[6, 2.9, 5.5]]))
})

test("boat: a rider who holds keys but says no place", async ({ scene, player, server, step, check }) => {
  await scene.place(strip("stone", [2, 2], [8, 8]))
  await scene.spawn("oak_boat", "4.5 1 5.5")
  await step(2)
  await tp(player, 4.5, 2, 3.5)
  await step(1)
  await player.interact("oak_boat")
  await player.keys("forward")
  await player.paddle(true, true)
  await step(2)
  await player.command("execute as @e[type=oak_boat] at @s run tp @s ~ ~3 ~")
  await step(10)
  check("there", await where(server))
})

for (const [name, keys, yaw] of [["forward", ["forward"], -90], ["backward", ["backward"], 90], ["left", ["left"], 0], ["forward across the rail", ["forward"], 0]] as const) {
  test(`minecart: a rider pushes it with keys (${name})`, async ({ scene, player, server, step, check }) => {
    await scene.place(strip("stone", [2, 2], [14, 4]))
    await scene.place(Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`${i + 2} 1 3`, "rail[shape=east_west]"])))
    await scene.spawn("minecart", "7.5 1 3.5")
    await tp(player, 7.5, 2, 1.5)
    await step(1)
    await player.interact("minecart")
    await step(1)
    await player.moveTo("7.5 1.5 3.5", { yaw, pitch: 0 })
    await player.keys(...keys)
    const seen: string[] = []
    for (let tick = 0; tick < 12; tick++) {
      await step(1)
      seen.push(...(await where(server)).map((entry) => `${tick}: ${entry}`))
    }
    await player.keys()
    await step(10)
    check("the way", seen)
    check("let go", await where(server))
  })
}
