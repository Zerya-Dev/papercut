import { createHash } from "node:crypto"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { test } from "mpt"
import { compound, get, linesOf, SavedWorld, set, text, type Tag } from "mpt/saved"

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
  rmSync(join(world.folder, "dimensions"), { recursive: true })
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
  const hills: Record<string, string> = {}
  for (let x = 7; x <= 11; x++) {
    for (let z = 7; z <= 11; z++) {
      const chunk = world.chunk(x, z)
      if (!chunk || get(chunk, "status", "text") !== "minecraft:full") continue
      const blocks = linesOf(chunk).filter(([path]) => path.endsWith(".block_states"))
      hills[`${x} ${z}`] = createHash("sha256").update(blocks.map((line) => line.join(" ")).sort().join("\n")).digest("hex").slice(0, 16)
    }
  }
  check("hills", hills)
})
