import { test } from "mpt"

const MARKS = {
  "0 0 0": "stone", "-1 -64 -1": "bedrock", "0 255 0": "glass", "15 100 15": "redstone_lamp[lit=true]", "40 3 -70": "oak_planks",
  "-100 0 100": "sticky_piston[facing=up,extended=false]", "100 -30 100": "repeater[facing=east,delay=3]",
}

// Enough different states in one section for every way in which a chunk can store its blocks.
const PALETTE = Object.fromEntries(
  Array.from({ length: 25 }, (_, note) => note).flatMap((note) =>
    ["harp", "bass", "snare", "hat", "flute", "bell", "guitar", "chime", "xylophone", "banjo", "pling", "bit"].map((instrument, index) => [
      `${-32 + (note % 5)} ${32 + index} ${Math.floor(note / 5)}`, `note_block[instrument=${instrument},note=${note},powered=false]`,
    ]),
  ),
)

test("chunk: a joining player gets every chunk in view once", { room: "large" }, async ({ scene, server, step, check }) => {
  await scene.place({ ...MARKS, ...PALETTE })
  await step(1)
  const [visitor] = await server.visit(["Newcomer"])
  check("received", await visitor!.received())
  check("blocks", await visitor!.blocks())
})

test("chunk: walking loads new chunks and unloads old ones", { room: "large" }, async ({ player, step, check }) => {
  check("before", await player.received())
  for (let part = 1; part <= 25; part++) {
    await player.moveTo(`${-0.5 + 4 * part} 2 ${-0.5 - 1.64 * part}`)
    await step(1)
  }
  await step(5)
  check("after", await player.received())
  for (let part = 24; part >= 0; part--) {
    await player.moveTo(`${-0.5 + 4 * part} 2 ${-0.5 - 1.64 * part}`)
    await step(1)
  }
  await step(5)
  check("back", await player.received())
})
