import { test, type Context } from "mpt"
import { at } from "./data/spawning.ts"
import { shown, ticks } from "./data/shown.ts"

const two = { players: ["Tester", "Watcher"] } as const
const large = { room: "large", players: ["Tester", "Watcher"] } as const

test("appear: a newcomer is shown to the others at once and sees them a tick later", two, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Watcher.leave()
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await scene.spawn("item", "-2.5 1 0.5", '{Item:{id:"stone"},PickupDelay:32767}')
  await scene.spawn("sheep", "0.5 1 2.5")
  await step(3)
  await Watcher.join()
  await step(3)
  check("Watcher sees", shown(Watcher).sort())
  check("Tester sees", shown(Tester).sort())
})

test("appear: who moves is seen by a newcomer before what stands", two, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Watcher.leave()
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await Tester.moveTo("-0.5 1 -0.5", { ground: true })
  await step(2)
  await Tester.moveTo("0.5 1 -0.5", { ground: true })
  await Watcher.join()
  await step(3)
  check("Watcher sees", shown(Watcher))
})

test("appear: leaving and joining again is a join", two, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await step(2)
  await Watcher.leave()
  await step(2)
  await Watcher.join()
  await step(3)
  check("Watcher sees", shown(Watcher).sort())
  check("Tester sees", shown(Tester).sort())
})

test("appear: a mob born between two ticks or by a command is shown in the next tick", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await step(2)
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await step(2)
  await player.command(`summon cow ${at(-2, 1, 0)} {NoAI:1b}`)
  await step(2)
  check("seen", shown(player))
})

test("appear: walking to the edge of sight shows and takes away in the tick of the step", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 9 })
  for (let x = 5; x <= 40; x += 1) await scene.place({ [`${x} 0 0`]: "stone" })
  await scene.spawn("pig", "36.5 1 0.5", "{NoAI:1b}")
  await step(2)
  for (const x of [3.5, 4.4, 4.6, 5.5, 4.6, 4.4, 3.5]) {
    await player.moveTo(`${x} 1 0.5`, { ground: true })
    await step(1)
  }
  check("seen", shown(player))
})

test("appear: a teleport to what was already sent shows it in the same tick", large, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Watcher.command(`forceload add ${at(170, 0, 0).split(" ")[0]} ${at(170, 0, 0).split(" ")[2]}`)
  await scene.spawn("pig", "170.5 1 0.5", "{NoAI:1b}")
  await Watcher.leave()
  await step(3)
  check("before", shown(Tester))
  await Tester.command(`summon sheep ${at(-1, 1, 2)} {NoGravity:1b}`)
  await Tester.command(`tp @s ${at(100, 1, 0)}`)
  await ticks(step, 4)
  check("seen", shown(Tester))
})

const forced = { ...large, timeout: 120_000 } as const

test("appear: a teleport to what is loaded and was not sent shows it a tick later", forced, async ({ players: { Tester, Watcher }, step, check }) => {
  await Watcher.command(`forceload add ${at(327, 0, 0).split(" ")[0]} ${at(327, 0, 0).split(" ")[2]}`)
  await step(20)
  await Watcher.command(`summon sheep ${at(327, 0, 0.5)} {NoGravity:1b}`)
  await step(1)
  await Watcher.leave()
  await step(3)
  const before = shown(Tester).length
  await Tester.command(`summon sheep ${at(-1, 2, 2)} {NoGravity:1b}`)
  await Tester.command(`tp @s ${at(320, 2, 0)}`)
  await ticks(step, 8)
  check("seen", shown(Tester).slice(before))
})

const fromDisk = async ({ server, players: { Tester, Watcher }, step }: Context<"Tester" | "Watcher">, arrival: number) => {
  await Watcher.command(`tp @s ${at(327, 2, 0)}`)
  await ticks(step, 20)
  await Watcher.command(`summon sheep ${at(327, 2, 0.5)} {NoGravity:1b}`)
  await step(1)
  await Watcher.leave()
  await server.stop()
  await server.start()
  await Tester.join()
  await step(10)
  const before = shown(Tester).length
  await Tester.command(`tp @s ${at(arrival, 2, 0)}`)
  await ticks(step, 30)
  return () => shown(Tester).slice(before)
}

test("appear: what is saved in the chunk a teleport arrives in is shown a tick later", forced, async (context) => {
  const seen = await fromDisk(context, 320)
  context.check("standing still", seen())
})

test("appear: what a teleport finds saved two chunks away stays unseen until the player moves", forced, async (context) => {
  const seen = await fromDisk(context, 290)
  context.check("standing still", seen())
  await context.players.Tester.moveTo("290.6 2 0.5")
  await ticks(context.step, 2)
  context.check("after a move", seen())
})

test("appear: who arrives in another dimension sees what is there a tick later", { dimensions: true }, async ({ player, step, check }) => {
  await player.command(`execute in the_nether run tp @s 0.5 120 0.5`)
  await ticks(step, 2)
  await player.command(`execute in the_nether run fill -3 119 -3 3 119 3 stone`)
  await player.command(`execute in the_nether run forceload add 0 0`)
  await step(1)
  await player.command(`execute in the_nether run summon pig 2.5 120 0.5 {NoAI:1b}`)
  await step(2)
  await player.command(`execute in minecraft:overworld run tp @s 0.5 66 0.5`)
  await ticks(step, 4)
  const before = shown(player).length
  await player.command(`summon sheep ${at(-1, 2, 2)} {NoGravity:1b}`)
  await player.command(`execute in the_nether run tp @s 0.5 120 0.5`)
  await ticks(step, 45)
  check("seen", shown(player).slice(before))
})

test("appear: two who change places between dimensions in one tick", { dimensions: true, players: ["Alice", "Bob"] }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Bob.command(`execute in the_nether run tp @s 0.5 120 0.5`)
  await step(1)
  await Bob.command(`execute in the_nether run fill -3 119 -3 3 119 3 stone`)
  await step(4)
  const seen = [shown(Alice).length, shown(Bob).length]
  await Alice.command(`execute in the_nether run tp @s 1.5 120 1.5`)
  await Bob.command(`execute in minecraft:overworld run tp @s 0.5 66 0.5`)
  await ticks(step, 4)
  check("Alice sees", shown(Alice).slice(seen[0]))
  check("Bob sees", shown(Bob).slice(seen[1]))
})

test("appear: who respawns is a newcomer to the others and to themselves", two, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await Tester.command("gamemode survival")
  await Tester.command("gamerule respawn_radius 0")
  await step(2)
  await Tester.command("kill @s")
  await step(3)
  await Tester.respawn()
  await ticks(step, 45)
  check("Tester sees", shown(Tester))
  check("Watcher sees", shown(Watcher))
})

test("appear: a newcomer is shown in one tick also what stands far off", { ...large, timeout: 120_000 }, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Watcher.leave()
  await scene.spawn("sheep", "31.5 1 0.5", "{NoGravity:1b}")
  await Tester.command(`summon pig ${at(150, 1, 0)} {NoAI:1b,NoGravity:1b}`)
  await step(20)
  await Watcher.join()
  await step(10)
  check("Watcher sees", shown(Watcher).sort())
})

const onAPig = async ({ scene, players: { Tester, Watcher }, step }: Context<"Tester" | "Watcher">, apart: boolean) => {
  await scene.floor("stone", { size: 9 })
  await Watcher.leave()
  await Tester.command("gamemode survival")
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await Tester.moveTo("0.5 1 0.5", { ground: true })
  await step(2)
  await Tester.command("ride @s mount @e[type=pig,limit=1]")
  await step(3)
  if (apart) await step(1)
  await Watcher.join()
  await step(3)
}

test("appear: a rider whose answer the server has had is shown with his mount", two, async (context) => {
  await onAPig(context, true)
  context.check("Watcher sees", shown(context.players.Watcher).sort())
})

test("appear: a rider whose answer comes with the join is shown before his mount", two, async (context) => {
  await onAPig(context, false)
  context.check("Watcher sees", shown(context.players.Watcher).sort())
})

test("appear: a newcomer who rides is shown everything at once", two, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await scene.spawn("pig", "-2.5 1 0.5", "{NoAI:1b,Tags:['ridden']}")
  await Watcher.command("gamemode survival")
  await Watcher.command("ride @s mount @e[type=pig,tag=ridden,limit=1]")
  await step(3)
  await Watcher.leave()
  await step(3)
  await Watcher.join()
  await step(3)
  // Which of the two pigs is named first differs between runs.
  check("Watcher sees", shown(Watcher, "appear", "passengers").map((line) => line.replace(/#\d+/, "")).sort())
  check("Tester sees", shown(Tester, "appear", "passengers", "disappear").sort())
})

test("appear: who join together are shown to whoever is there at once", two, async ({ server, players: { Tester }, step, check }) => {
  await step(2)
  await server.visit(["Ann", "Ben", "Cid"])
  await step(2)
  check("Tester sees", shown(Tester).map((line) => line.replace(/^\d+ /, "")).sort())
})

test("appear: what a creature wears is told before its state, what a player wears after", two, async ({ scene, players: { Tester, Watcher }, step, check }) => {
  await scene.floor("stone", { size: 9 })
  await Watcher.leave()
  await scene.spawn("pig", "2.5 1 0.5", "{NoAI:1b}")
  await step(3)
  await Watcher.join()
  await step(3)
  const before = shown(Watcher, "equip", "state", "flags", "pose", "swing").length
  await Tester.command("item replace entity @e[type=pig,limit=1] saddle with saddle")
  await Tester.command("data merge entity @e[type=pig,limit=1] {Glowing:1b}")
  await Tester.hold("stick")
  await Tester.swing()
  await Tester.sneak(true)
  await step(3)
  // The order of two entities' data within the tracker is not fixed.
  check("Watcher sees", shown(Watcher, "equip", "state", "flags", "pose", "swing").slice(before).filter((line) => !line.endsWith("Tester flags")))
})
