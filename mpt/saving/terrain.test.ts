import { rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "mpt"
import { blocksOf, type Compound, compound, find, get, SavedWorld, set, text, type Tag } from "mpt/saved"

/** What hills are made of before anything grows on them, and the kinds of stone that lie in it. */
const GROUND = /^(stone|granite|diorite|andesite|tuff|deepslate|dirt|coarse_dirt|grass_block|podzol|mud|clay|sand|sandstone|gravel|water)$/
const COLUMNS = [2, 7, 12].flatMap((z) => [2, 7, 12].map((x) => z * 16 + x))

/** How high the ground is in nine columns. Trees and ores of vanilla depend on which chunk was finished first. */
function heightsOf(chunk: Compound): (number | undefined)[] {
  const sections = get(chunk, "sections", "list").flatMap((section) =>
    find(section, "block_states") ? [{ y: get(section, "Y", "byte") * 16, blocks: blocksOf(section) }] : [])
  return COLUMNS.map((column) => {
    const heights = sections.flatMap(({ y, blocks }) => Array.from({ length: 16 }, (_, layer) => layer).filter((layer) => GROUND.test(blocks[layer * 256 + column]!)).map((layer) => y + layer))
    return heights.length ? Math.max(...heights) : undefined
  })
}

const long = (value: bigint): Tag => ({ type: "long", value })

// The first server makes hills, and unfinished chunks around them. The next one gets the world and must not take them for
// finished ones, so that the last one goes on with them where the first one stopped.
test("chunk: unfinished ones at the edge grow into the same hills", { timeout: 120_000 }, async ({ player, server, step, check }) => {
  // Hills need ticks, and only visitors come in while time passes. One of them will come back far from the other.
  await server.visit(["Near", "Far"])
  await player.command("tp Far 150 200 150")
  await step(2)
  await server.stop()
  const world = new SavedWorld(server.world)
  world.change("data/minecraft/world_gen_settings.dat", (settings) => {
    set(settings, "data.seed", long(981n))
    set(settings, "data.dimensions.minecraft:overworld.generator", compound({
      type: text("minecraft:noise"),
      settings: text("minecraft:overworld"),
      biome_source: compound({ type: text("minecraft:multi_noise"), preset: text("minecraft:overworld") }),
    }))
  })
  rmSync(join(world.folder, "dimensions"), { recursive: true, force: true })
  await server.start()
  await server.visit(["Near"])
  await step(20)
  await server.restart()
  await server.stop()
  const statuses = [-1, 0].flatMap((x) => [-1, 0].flatMap((z) => world.region(x * 32, z * 32).chunks())).map(({ x, z }) => get(world.chunk(x, z)!, "status", "text"))
  check("has finished and unfinished chunks", [statuses.includes("minecraft:full"), statuses.some((status) => status !== "minecraft:full")])
  await server.start()
  await server.visit(["Far"])
  await step(40)
  await server.stop()
  const hills: Record<string, unknown> = {}
  for (let x = 7; x <= 11; x++) {
    for (let z = 7; z <= 11; z++) {
      const chunk = world.chunk(x, z)
      if (!chunk || get(chunk, "status", "text") !== "minecraft:full") continue
      hills[`${x} ${z}`] = heightsOf(chunk)
    }
  }
  check("hills", hills)
})
