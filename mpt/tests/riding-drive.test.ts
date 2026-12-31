import { type Context, type Player, test } from "mpt"
import { data, one, places, rides, sounds, sources } from "./data/riding.ts"
import { night } from "./data/mobs.ts"

const players = ["Tester", "Watcher"] as const
type Name = (typeof players)[number]

/** Without the arrival of who looks on, whom a server may have shown before the test began. */
const learned = (player: Player) => rides(player).filter((probe: any) => !(probe.change === "appear" && probe.entity === "Watcher"))

/** Where the pig is and looks, as the server has it, and where its rider is. */
const where = async (context: Context<Name>) => [
  ...(await data(context, one("pig"), "Pos", "Rotation", "Health")),
  ...(await data(context, "Tester", "Pos")),
]

/** What the one who watches learned about the pig. */
const watched = (watcher: Player) =>
  watcher.saw("entity").flatMap((probe: any) => {
    if (probe.entity !== "pig" || probe.change === "velocity") return []
    const { steps: _, ...rest } = probe
    return [rest]
  })

/** A saddled pig with the Tester on it, the carrot on a stick in their hand, and somebody who looks on. */
async function mount(context: Context<Name>, blocks: Record<string, string> = {}, more = ""): Promise<string> {
  const { scene, players: { Tester, Watcher }, step } = context
  await scene.floor("stone", { size: 25 })
  await scene.place(blocks)
  await night(context)
  await Tester.command("gamemode survival")
  await Watcher.moveTo("0.5 1 -6.5", { yaw: 0, pitch: 0, ground: true })
  await Tester.moveTo("-1.5 1 0.5", { yaw: 0, pitch: 0, ground: true })
  const pig = await scene.spawn("pig", "0.5 1 0.5", `{NoAI:1b,Rotation:[0f,0f],equipment:{saddle:{id:"saddle"}}${more}}`, { seed: "1" })
  await Tester.give("carrot_on_a_stick", 1, { slot: "hotbar.0" })
  await step(2)
  await Tester.interact(pig)
  await step(2)
  return pig
}

type Way = [x: number, y: number, z: number]

async function drive(context: Context<Name>, way: readonly Way[], { yaw = 0, pitch = 0, ground = true } = {}): Promise<void> {
  const { players: { Tester }, step } = context
  for (const [x, y, z] of way) {
    await Tester.drive(`${x} ${y} ${z}`, { yaw, pitch, ground })
    await step(1)
  }
}

const along = (z: number, ticks: number, y = 1): Way[] => Array.from({ length: ticks }, (_, i) => [0.5, y, Math.round((z + (i + 1) * 0.2) * 10) / 10])

async function see(context: Context<Name>, name: string): Promise<void> {
  const { players: { Watcher }, step, check } = context
  await step(3)
  check(name, await where(context))
  check(`${name}, watched`, watched(Watcher))
}

test("riding: a pig goes straight, turns, goes up a step and down", { players }, async (context) => {
  const { players: { Tester }, step, check } = context
  await mount(context, { "-2 1 4": "stone", "-1 1 4": "stone", "0 1 4": "stone", "1 1 4": "stone" })
  await drive(context, along(0.5, 10))
  await see(context, "straight")
  await Tester.moveTo("-1.5 1 0.5", { yaw: -90, pitch: 40 })
  await step(1)
  check("the look alone", await where(context))
  await drive(context, [[0.7, 1, 2.5], [0.9, 1, 2.5], [1.1, 1, 2.5]], { yaw: -90, pitch: 20 })
  await see(context, "turned")
  await drive(context, [[0.9, 1.5, 3], [0.5, 2, 3.5], [0.5, 2, 4.5]])
  await see(context, "up")
  await drive(context, [[0.5, 1.8, 5.4], [0.5, 1, 5.6], [0.5, 1, 5.8]])
  await see(context, "down")
  check("sounds", sounds(context.players.Watcher))
  check("its source", await sources(context))
})

test("riding: what the server does not take from a rider", { players }, async (context) => {
  const { players: { Tester, Watcher }, check } = context
  await mount(context, { "0 1 3": "stone", "0 2 3": "stone" })
  await drive(context, [[0.5, 1, 1.5]])
  await drive(context, [[0.5, 1, 2.8]])
  check("into a wall", [...(await where(context)), ...learned(Tester)])
  await drive(context, [[0.5, 1, 11.9]])
  check("far at once", [...(await where(context)), ...learned(Tester)])
  await drive(context, [[0.5, 1, -8]])
  check("not too far", [...(await where(context)), ...learned(Tester)])
  check("watched", watched(Watcher))
})

test("riding: without the carrot the pig is not steered", { players }, async (context) => {
  const { players: { Tester }, check } = context
  await mount(context)
  await Tester.select(1)
  await drive(context, along(0.5, 3))
  check("with an empty hand", [...(await where(context)), ...learned(Tester)])
  await Tester.select(0)
  await drive(context, along(0.5, 3))
  check("with it again", [...(await where(context)), ...learned(Tester)])
})

test("riding: a pig falls with its rider", { players }, async (context) => {
  const { players: { Tester }, step, check } = context
  await mount(context)
  await drive(context, [[0.5, 5, 0.5], [0.5, 9, 0.5]], { ground: false })
  await drive(context, [[0.5, 7, 0.5], [0.5, 4, 0.5]], { ground: false })
  await drive(context, [[0.5, 1, 0.5]])
  await step(3)
  check("landed", [...(await where(context)), `health ${Tester.health}`])
  check("seen", learned(Tester))
  check("sounds", sounds(Tester))
})

test("riding: into water", { players }, async (context) => {
  const { players: { Tester, Watcher }, step, check } = context
  const pool: Record<string, string> = {}
  for (let x = -2; x <= 2; x++) {
    for (let z = 3; z <= 7; z++) {
      for (let y = 1; y <= 3; y++) pool[`${x} ${y} ${z}`] = x === -2 || x === 2 || z === 3 || z === 7 ? "glass" : "water"
    }
  }
  await mount(context, pool)
  for (const y of [4, 3, 2.6, 2.2, 1.8, 1.4, 1]) {
    await drive(context, [[0.5, y, 4.5]], { ground: false })
    check(`at ${y}`, await data(context, "Tester", "RootVehicle.Entity.id", "Pos"))
  }
  await step(3)
  check("after", await places(context))
  check("seen", learned(Tester))
  check("watched", watched(Watcher))
})

const boost = (context: Context<Name>) => data(context, one("pig"), "item_based_steering")

async function hurry(context: Context<Name>): Promise<void> {
  await context.players.Tester.useAhead(0)
  await context.step(1)
}

test("riding: the carrot on a stick boosts and wears", { players, timeout: 120_000 }, async (context) => {
  const { players: { Tester, Watcher }, step, check } = context
  await mount(context)
  await hurry(context)
  check("first", [Tester.inventory, ...(await boost(context))])
  await hurry(context)
  check("again at once", [Tester.inventory, ...(await boost(context))])
  await drive(context, along(0.5, 5))
  check("later", await boost(context))
  await step(700)
  check("after it", [...(await boost(context)), watched(Watcher).filter((probe: any) => probe.boost !== undefined)])
  for (const use of ["second", "third", "fourth"]) {
    await hurry(context)
    check(use, [Tester.inventory, ...(await boost(context))])
    await step(720)
  }
  check("boosts seen", watched(Watcher).filter((probe: any) => probe.boost !== undefined))
  check("by the rider", Tester.saw("entity").filter((probe: any) => probe.boost !== undefined))
  check("sounds", sounds(Tester))
  check("its source", await sources(context))
})

test("riding: the carrot on a stick off the pig, and in the other hand", { players }, async (context) => {
  const { players: { Tester, Watcher }, step, check } = context
  await mount(context)
  await Tester.give("carrot_on_a_stick", 1, { slot: "weapon.offhand" })
  await Tester.select(1)
  await step(1)
  await Tester.useOffhand()
  await step(2)
  check("the other hand", [Tester.inventory, ...(await boost(context))])
  await drive(context, along(0.5, 3))
  check("steered from the other hand", await where(context))
  await Tester.sneak()
  await step(2)
  await Tester.sneak(false)
  await Tester.useOffhand()
  await step(2)
  check("on the ground", [Tester.inventory, ...(await boost(context))])
  check("watched", watched(Watcher))
})

test("riding: how often one who does not steer is put back", { players }, async (context) => {
  const { players: { Tester }, step, check } = context
  await mount(context)
  await Tester.give("stick", 1, { slot: "hotbar.0" })
  await step(25)
  const corrections = () => learned(Tester).filter((probe: any) => probe.change === "put-back").map((probe: any) => probe.tick)
  for (let tick = 0; tick < 6; tick++) await drive(context, [[0.5, 1, 2.5]])
  check("more than a block off, six ticks running", corrections())
  await step(25)
  for (let tick = 0; tick < 45; tick++) await drive(context, [[0.5, 1, 0.9 + (tick % 2) * 0.1]])
  check("less than a block off, 45 ticks running", corrections())
  check("the pig", await where(context))
})
