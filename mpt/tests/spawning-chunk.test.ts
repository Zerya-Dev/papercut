import { type Context, test } from "mpt"
import { type Attempt, at, BOTTOM, box, layer, midnight, overhead, room, spawning } from "./data/spawning.ts"

interface Ground {
  blocks: Record<string, string>
  attempt: Attempt
  before?: (context: Context) => Promise<void>
  player?: (context: Context) => Promise<void>
}

async function attempt(context: Context, { blocks, attempt, before, player = overhead }: Ground): Promise<void> {
  const { scene, step } = context
  await scene.place(blocks)
  await player(context)
  await before?.(context)
  await step(1)
  await spawning(context, attempt)
}

const ground = (name: string, options: Ground) => test(name, (context) => attempt(context, options))

const animals = (times: number): Attempt => ({ category: "creature", times })

ground("entity: monsters spawn in a chunk (dark room)", { blocks: room(3), attempt: { times: 60 } })
ground("entity: monsters spawn in a chunk (open, night)", { blocks: layer("stone"), before: midnight, attempt: { times: 60 } })
ground("entity: monsters spawn in a chunk (open, noon)", { blocks: layer("stone"), attempt: { times: 60 } })
ground("entity: monsters spawn in a chunk (torches)", {
  blocks: { ...room(3), "48 -127 48": "torch", "49 -127 57": "torch" },
  attempt: { times: 150 },
})

ground("entity: monsters spawn in a chunk (player 16 above)", {
  blocks: room(3),
  player: ({ player }) => player.command(`tp @s ${at(54, BOTTOM + 16, 54)}`),
  attempt: { times: 60 },
})
ground("entity: monsters spawn in a chunk (player beside)", {
  blocks: box("stone", [31, BOTTOM, 47], [62, BOTTOM, 62]),
  player: ({ player }) => player.command(`tp @s ${at(32, BOTTOM + 1, 54)}`),
  before: midnight,
  attempt: { times: 80 },
})

for (const floor of ["glass", "stone_slab[type=bottom]", "stone_slab[type=top]", "oak_leaves[persistent=true]", "bedrock"]) {
  const short = floor.replace("oak_", "").replace(/\[type=(\w+)\]/, " $1").replace(/\[.*/, "").replace("stone_slab", "slab")
  ground(`entity: monsters spawn in a chunk (${short} floor)`, { blocks: room(3, floor), attempt: { times: 60 } })
}

ground("entity: monsters spawn in a chunk (room 1 high)", { blocks: room(1), attempt: { times: 150 } })
ground("entity: monsters spawn in a chunk (room 2 high)", { blocks: room(2), attempt: { times: 60 } })

const corridors = room(3)
for (let x = 49; x < 62; x += 2) Object.assign(corridors, box("stone", [x, BOTTOM + 1, 48], [x, BOTTOM + 3, 61]))
ground("entity: monsters spawn in a chunk (corridors 1 wide)", { blocks: corridors, attempt: { times: 100 } })

ground("entity: monsters spawn in a chunk (peaceful)", {
  blocks: room(3),
  before: ({ player }) => player.command("difficulty peaceful"),
  attempt: { times: 60 },
})

const grass = layer("grass_block")
ground("entity: animals spawn in a chunk (noon)", { blocks: grass, attempt: animals(30) })
ground("entity: animals spawn in a chunk (night)", { blocks: grass, before: midnight, attempt: animals(30) })
ground("entity: animals spawn in a chunk (stone)", { blocks: layer("stone"), attempt: animals(30) })
ground("entity: animals spawn in a chunk (dark roof)", { blocks: room(3, "grass_block"), attempt: animals(60) })
ground("entity: animals spawn in a chunk (lit roof)", {
  blocks: { ...room(3, "grass_block"), ...box("glowstone", [51, -124, 51], [58, -124, 58]) },
  attempt: animals(60),
})

ground("entity: monsters stay in each other's way in a small room", {
  blocks: { ...box("stone", [51, BOTTOM, 51], [56, BOTTOM + 4, 56]), ...box("air", [52, BOTTOM + 1, 52], [55, BOTTOM + 3, 55]) },
  attempt: { times: 3000, keep: true },
})

test("entity: monsters keep away from the world's spawn point", async (context) => {
  await attempt(context, {
    blocks: room(3),
    before: ({ player }) => player.command(`setworldspawn ${at(35, BOTTOM + 1, 54)}`),
    attempt: { times: 300 },
  })
})

ground("entity: nothing spawns in a chunk without ground", { blocks: layer("stone"), attempt: { chunk: [2, 3], times: 100 } })

ground("entity: bats spawn in a chunk (dark room)", { blocks: room(3), attempt: { category: "ambient", times: 100 } })

const pool = box("water", [47, BOTTOM, 47], [62, BOTTOM + 4, 62])
for (const category of ["water_ambient", "water_creature"] as const) {
  ground(`water: fish and squids spawn in a chunk (${category})`, {
    blocks: pool,
    before: ({ player }) => player.command(`fillbiome ${at(47, BOTTOM, 47)} ${at(62, BOTTOM + 8, 62)} ocean`),
    attempt: { category, times: 40 },
  })
}
