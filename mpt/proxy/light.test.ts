import { type Context, type Player, test } from "mpt"

// What the server tells about light when a block changes in a chunk that players have already, for
// `just proxy explore mpt/proxy/light.test.ts -e vanilla-recorded` and then `just proxy list --name light_update`.

/** Near stands in the chunk of the change, the others so many chunks to the east. They see three chunks far, so it is the last one for Three. */
const CHUNKS_AWAY = { Near: 0, One: 1, Two: 2, Three: 3 } as const

const AS_FAR_AS_ALLOWED = 8

/** From a place in the scene to one in the world, for commands. */
const inWorld = (pos: string): string => {
  const [x, y, z] = pos.split(" ").map(Number) as [number, number, number]
  return `${x + 1} ${y + 64} ${z + 1}`
}

async function goEast({ step }: Pick<Context, "step">, players: Partial<Record<keyof typeof CHUNKS_AWAY, Player>>): Promise<void> {
  const far = Object.entries(players).map(([name, player]) => ({ player, x: CHUNKS_AWAY[name as keyof typeof CHUNKS_AWAY] * 16 + 7.5 }))
  for (const place of ["3.5 7 3.5", "7.5 12 7.5"]) {
    for (const { player } of far) await player.moveTo(place)
    await step()
  }
  for (let x = 7.5; far.some((one) => one.x > x); ) {
    x += AS_FAR_AS_ALLOWED
    for (const one of far) if (x <= one.x) await one.player.moveTo(`${x} 12 7.5`)
    await step()
  }
  await step(10)
}

const set = (player: Player, pos: string, block: string) => player.command(`setblock ${inWorld(pos)} ${block}`)

test("who hears of a torch, by distance", { players: ["Near", "One", "Two", "Three"] }, async ({ scene, players, step }) => {
  await scene.place(floor)
  await goEast({ step }, players)
  await set(players.Near, "7 1 7", "torch")
  await step(20)
  await set(players.Near, "7 1 7", "air")
  await step(20)
})

/** One player who has all chunks around the change, and one who has it at the edge of his view. */
const watched = { players: ["Near", "Three"] } as const

/** A name, the blocks of the scene, and what happens in it. */
function scene(name: string, blocks: Record<string, string>, act: (player: Player, step: Context["step"]) => Promise<void>): void {
  test(name, watched, async ({ scene, players, step }) => {
    await scene.place(blocks)
    await goEast({ step }, players)
    await act(players.Near, step)
  })
}

function box([x0, y0, z0]: number[], [x1, y1, z1]: number[], block: string): Record<string, string> {
  const blocks: Record<string, string> = {}
  for (let x = x0!; x <= x1!; x++) for (let y = y0!; y <= y1!; y++) for (let z = z0!; z <= z1!; z++) blocks[`${x} ${y} ${z}`] = block
  return blocks
}

const floor = box([-1, 0, -1], [14, 0, 14], "stone")
const room = { ...box([2, 0, 2], [12, 6, 12], "stone"), ...box([3, 1, 3], [11, 5, 11], "air") }

const torchAt = (pos: string, block = "torch") => async (player: Player, step: Context["step"]) => {
  await set(player, pos, block)
  await step(20)
  await set(player, pos, "air")
  await step(20)
}

scene("a torch on open ground", floor, torchAt("7 1 7"))
scene("a torch in a closed room", room, torchAt("7 1 7"))
scene("a torch beside a chunk border", floor, torchAt("14 1 7"))
scene("a torch at the corner of four chunks", floor, torchAt("14 1 14"))
scene("light into the section above", { "7 14 7": "stone" }, torchAt("7 15 7"))
scene("light below the lowest blocks", { "7 0 7": "stone" }, torchAt("7 -20 7", "glowstone"))
scene("a hole in the roof of a closed room", room, async (player, step) => {
  await set(player, "7 6 7", "air")
  await step(20)
  await set(player, "7 6 7", "stone")
  await step(20)
})
scene("a lone block high in the air", floor, torchAt("7 60 7", "stone"))
scene("a lamp that switches every 2 ticks", { ...floor, "7 1 7": "redstone_lamp" }, async (player, step) => {
  for (let times = 0; times < 5; times++) {
    await set(player, "7 1 8", "redstone_block")
    await step(2)
    await set(player, "7 1 8", "air")
    await step(2)
  }
  await step(10)
})
scene("a lamp set lit and unlit every 2 ticks", floor, async (player, step) => {
  for (let times = 0; times < 10; times++) {
    await set(player, "7 1 7", times % 2 ? "redstone_lamp" : "redstone_lamp[lit=true]")
    await step(2)
  }
  await step(10)
})
scene("two torches in one tick", floor, async (player, step) => {
  await set(player, "4 1 4", "torch")
  await set(player, "11 1 11", "torch")
  await step(20)
})
scene("a cube of stone filled at once", floor, async (player, step) => {
  await player.command("fill 1 64 1 14 79 14 stone")
  await step(20)
})
scene("lava over a floor", floor, async (player, step) => {
  await set(player, "7 1 7", "lava")
  await step(65)
})
