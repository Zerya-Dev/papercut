import { type Context, test } from "mpt"
import { square, STATES } from "./scenes.ts"

type Blocks = Record<string, string>

/** Each server of a chain gets the world once, so a test goes through three starts. */
async function throughRestarts({ scene, player, server, step, check }: Context, blocks: Blocks): Promise<void> {
  await scene.place(blocks)
  await step(1)
  check("blocks", Object.keys(blocks).length)
  for (const time of ["first", "second"]) {
    await server.restart()
    await player.join()
    check(`lost at the ${time} restart`, Object.fromEntries(Object.entries(blocks).map(([pos, state]) => [pos, `${state} -> ${player.block(pos)}`]).filter((pair) => {
      const [before, after] = pair[1]!.split(" -> ")
      return before !== after
    })))
  }
}

const NOTES = Array.from({ length: 25 }, (_, note) => ["harp", "bass", "bell", "flute", "chime", "guitar", "xylophone", "pling", "banjo", "bit", "snare", "hat"]
  .map((instrument) => `note_block[instrument=${instrument},note=${note},powered=false]`)).flat()

/** Whole sections of 16 x 16 x 16, by their lowest y in the scene. The player starts in the free ones from 0 to 16. */
const SECTIONS: Record<string, [y: number, states: string[]]> = {
  "1 state at the bottom of the world": [-128, ["stone"]],
  "2 states": [-112, STATES.slice(0, 2)],
  "16 states": [-96, STATES.slice(0, 16)],
  "17 states": [-80, STATES.slice(0, 17)],
  "33 states": [-64, NOTES.slice(0, 33)],
  "300 states": [32, NOTES],
  "2 states at the top of the world": [240, ["oak_log[axis=y]", "hopper[enabled=true,facing=down]"]],
}

test("chunk: sections with 1 to 300 states go through restarts", { timeout: 60_000 }, async (context) => {
  const blocks: Blocks = {}
  for (const [y, states] of Object.values(SECTIONS)) {
    // The step is odd, so neighbours differ and every state occurs.
    for (const [index, pos] of square([-1, 14], [y, y + 15], [-1, 14]).entries()) blocks[pos] = states[(index * 7 + (index >> 8)) % states.length]!
  }
  await throughRestarts(context, blocks)
})

test("chunk: a few blocks go through restarts where four region files meet", async (context) => {
  const across = [-49, -34, -33, -32, -18, -17, -16, -2, -1, 0, 14, 15, 30, 31]
  await throughRestarts(context, Object.fromEntries(across.flatMap((x) => across.map((z, index) => [`${x} ${index % 5} ${z}`, STATES[(index + x + 50) % STATES.length]!]))))
})
