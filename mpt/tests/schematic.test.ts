import { fileURLToPath } from "node:url"
import { test } from "mpt"
import { DOOR } from "../src/fake/door.ts"
import { litematica, sponge, structure } from "../src/fake/schematics.ts"
import { writeWhole } from "../src/files.ts"

// Written here and not committed, because no .nbt file may be in this repository.
const FILES = {
  "Sponge v2": ["door-2.schem", sponge(2, DOOR)],
  "Sponge v3": ["door-3.schem", sponge(3, DOOR)],
  Litematica: ["door.litematic", litematica([DOOR], {}, "high")],
  structure: ["door.nbt", structure(DOOR)],
} as const

for (const [name, [file, bytes]] of Object.entries(FILES)) {
  const path = fileURLToPath(new URL(`../../.mpt/schematics/${file}`, import.meta.url))
  writeWhole(path, bytes)

  test(`schematic: loaded machine moves there and back (${name})`, async ({ scene, player, step }) => {
    await scene.load(path)
    await player.use("0 1 1")
    await step(30)
    await player.use("0 1 1")
    await step(30)
  })
}
