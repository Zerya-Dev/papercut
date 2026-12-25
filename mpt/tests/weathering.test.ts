import { test } from "mpt"
import { at, type Blocks, plus, type Pos, SIDES } from "./every-block/cells.ts"

const FRESH: Record<string, string> = {
  block: "copper_block",
  door: "copper_door",
  chest: "copper_chest",
  exposed: "exposed_copper",
}

const SIDE = 5

/** Far enough from each other that no block counts for another one, or all side by side. */
const GROUPS = { alone: 5, together: 1 }

for (const [group, gap] of Object.entries(GROUPS)) {
  for (const [name, block] of Object.entries(FRESH)) {
    if (name === "door" && group === "together") continue
    test(`block: copper weathers (${name}, ${group})`, { repeat: 20 }, async ({ scene, player, step, check }) => {
      const places: Pos[] = Array.from({ length: SIDE ** 3 }, (_, index) => [(index % SIDE) * gap, Math.floor(index / SIDE ** 2) * gap, (Math.floor(index / SIDE) % SIDE) * gap])
      const blocks: Blocks = {}
      for (const place of places) {
        blocks[at(place)] = block
        if (name !== "door") continue
        blocks[at(plus(place, SIDES.up))] = `${block}[half=upper]`
        blocks[at(plus(place, SIDES.down))] = "stone"
      }
      await scene.place(blocks)
      await player.command("gamerule random_tick_speed 1000")
      await step(40)
      check("changed", places.filter((place) => !player.block(at(place)).startsWith(block)).length)
    })
  }
}
