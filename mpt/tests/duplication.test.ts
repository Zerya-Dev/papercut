import { test, type Context } from "mpt"

type Blocks = Record<string, string>

// Each fan hangs on a slime block. It loses its hold in the middle of the stroke, and its neighbours hear about it: TNT
// that already has a signal and did not notice lights then. If the piston has not come to it yet, it moves on as a block too.
const LEVER = "lever[face=floor,facing=east,powered=false]"
const fan = (facing: string) => `dead_tube_coral_wall_fan[facing=${facing},waterlogged=false]`
const machine = (piston: string): Blocks => ({ "0 0 0": "stone", "0 1 0": LEVER, "1 1 0": `${piston}[facing=east]`, "2 1 0": "slime_block" })

const MACHINES: Record<string, Blocks> = {
  "the fan below the tnt": { ...machine("sticky_piston"), "2 2 0": "slime_block", "2 2 1": "tnt", "2 1 1": fan("south"), "2 3 1": "redstone_block" },
  "the fan above the tnt": { ...machine("sticky_piston"), "2 2 0": "slime_block", "2 1 1": "tnt", "2 2 1": fan("south"), "2 0 1": "redstone_block" },
  "the fan in front of the tnt": { ...machine("sticky_piston"), "3 1 0": "slime_block", "2 1 1": "tnt", "3 1 1": fan("south"), "2 0 1": "redstone_block" },
  "the fan behind the tnt": { ...machine("sticky_piston"), "3 1 0": "slime_block", "3 1 1": "tnt", "2 1 1": fan("south"), "3 0 1": "redstone_block" },
  "two tnt at one fan": { ...machine("sticky_piston"), "2 2 0": "slime_block", "2 2 1": "tnt", "2 3 0": "slime_block", "2 3 1": "tnt", "2 1 1": fan("south"), "2 2 2": "redstone_block", "2 3 2": "redstone_block" },
  "a piston that does not pull": { ...machine("piston"), "2 2 0": "slime_block", "2 2 1": "tnt", "2 1 1": fan("south"), "2 3 1": "redstone_block" },
}

const PLACES = [1, 2, 3, 4].flatMap(x => [1, 2, 3].map(y => `${x} ${y} 1`))

async function follow({ server, step }: Context, ticks: number) {
  const seen = []
  for (let tick = 0; tick < ticks; tick++) {
    await step(1)
    for (const { pos, velocity, ground, age } of await server.entities("tnt")) seen.push({ tick, pos, velocity, ground, age })
  }
  return seen
}

/** Nobody is there for whom vanilla would look for places to spawn, and the next draws of the world are the same in every run. */
async function pull({ player, server }: Context, powered: boolean) {
  await server.spawnInChunk([0, 0], "monster", { seed: "42", times: 1 })
  await player.command(`setblock 1 65 1 lever[face=floor,facing=east,powered=${powered}]`)
}

for (const [name, blocks] of Object.entries(MACHINES)) test(`duplication: ${name}`, async context => {
  const { scene, player, server, step, check } = context
  await scene.place(blocks)
  await player.command("gamemode spectator")
  await step(2)
  check("before", await server.entities("tnt"))
  await pull(context, true)
  check("out", await follow(context, 6))
  check("tnt that moved on", PLACES.filter(at => player.block(at).startsWith("tnt")))
  await pull(context, false)
  check("back", await follow(context, 8))
  check("tnt that is left", PLACES.filter(at => player.block(at).startsWith("tnt")))
  check("what a player hears", player.saw("sound"))
})

for (const fuse of [1, 2, 3, 4]) test(`duplication: tnt explodes beside tnt on its way (fuse ${fuse})`, async context => {
  const { scene, player, step, check } = context
  await scene.place({ "0 0 0": "obsidian", "0 1 0": LEVER, "1 1 0": "piston[facing=east]", "2 1 0": "tnt", "3 0 0": "obsidian" })
  await player.command("gamemode spectator")
  await step(2)
  await scene.spawn("tnt", "3.5 1 2.5", `{fuse:${fuse},NoGravity:1b}`)
  await pull(context, true)
  check("the entities", await follow(context, 8))
  check("the blocks", ["1 1 0", "2 1 0", "3 1 0"].map(at => player.block(at)))
})
