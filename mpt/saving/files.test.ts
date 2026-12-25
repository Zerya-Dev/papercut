import { randomBytes } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import { test } from "mpt"
import { compound, get, int, linesOf, list, type Packing, SavedWorld, set, type Tag, text, byte } from "mpt/saved"

/** A scene begins at this block of the world. */
const [X, Y, Z] = [1, 64, 1]

test("chunk: the least that a file needs is enough", { timeout: 60_000 }, async ({ scene, player, server, step, check }) => {
  const blocks = { "0 0 0": "stone", "1 3 0": "glowstone", "-3 1 -4": "oak_leaves[distance=7,persistent=true]", "5 -60 5": "stone", "3 90 7": "glass", "-20 4 9": "torch" }
  await scene.place({ ...blocks, "-20 3 9": "stone" })
  await step(1)
  await server.stop()
  const world = new SavedWorld(server.world)
  for (let x = -2; x <= 1; x++) {
    for (let z = -2; z <= 1; z++) {
      const { DataVersion, xPos, yPos, zPos, sections } = Object.fromEntries(world.chunk(x, z)!.value) as Record<string, Tag>
      const least = get(compound({ sections: sections! }), "sections", "list").map((section) => {
        const { Y, block_states } = Object.fromEntries((section as Extract<Tag, { type: "compound" }>).value) as Record<string, Tag>
        return compound({ Y: Y!, block_states: block_states! })
      })
      world.writeChunk(x, z, compound({ DataVersion: DataVersion!, status: text("minecraft:full"), xPos: xPos!, yPos: yPos!, zPos: zPos!, sections: list(least) }))
    }
  }
  await server.start()
  await player.join()
  check("blocks", Object.fromEntries(Object.keys(blocks).map((pos) => [pos, player.block(pos)])))
  // Only a chunk that has changed is saved again.
  await player.command(`setblock ${X + 1} ${Y - 60} ${Z + 1} stone`)
  await step(1)
  await server.stop()
  const saved = linesOf(world.chunk(0, 0)!).filter(([path]) => /Heightmaps|Light|biomes/.test(path))
  check("what the server worked out", Object.fromEntries(saved))
})

test("chunk: one file holds chunks that are packed in four ways", { timeout: 60_000 }, async ({ scene, player, server, step, check }) => {
  const chunks: [string, number, number, Packing][] = [["3 0 3", 0, 0, "gzip"], ["19 1 3", 1, 0, "zlib"], ["3 2 19", 0, 1, "none"], ["19 3 19", 1, 1, "lz4"]]
  await scene.place(Object.fromEntries(chunks.map(([pos]) => [pos, "gold_block"])))
  await step(1)
  await server.stop()
  const world = new SavedWorld(server.world)
  for (const [, x, z, packing] of chunks) world.writeChunk(x, z, world.chunk(x, z)!, { packing })
  for (const time of ["first", "second"]) {
    await server.start()
    await player.join()
    check(`blocks after the ${time} start`, chunks.map(([pos]) => player.block(pos)))
    // The first server has to write into the same file.
    if (time === "first") await player.command(`setblock ${X + 19} ${Y + 1} ${Z + 3} air`)
    await step(1)
    await server.stop()
  }
})

test("chunk: one of more than a megabyte has a file of its own", { timeout: 60_000 }, async ({ scene, player, server, step, check }) => {
  await scene.place({ "2 0 2": "chest", "1 0 1": "gold_block", "0 0 1": "gold_block" })
  await step(1)
  await server.stop()
  const world = new SavedWorld(server.world)
  const large = () => world.files("**/region/*.mcc")
  const chunk = world.chunk(0, 0)!
  // Random letters stay large however they are packed.
  const items = Array.from({ length: 27 }, (_, slot) => compound({
    Slot: byte(slot), id: text("minecraft:stone"), count: int(slot + 1), components: compound({ "minecraft:custom_data": compound({ noise: text(randomBytes(45_000).toString("base64")) }) }),
  }))
  set(chunk, "block_entities", list([compound({ id: text("minecraft:chest"), x: int(X + 2), y: int(Y), z: int(Z + 2), Items: list(items) })]))
  world.writeChunk(0, 0, chunk)
  await server.start()
  await player.join()
  await player.break("1 0 1")
  await step(1)
  await server.stop()
  check("files after a change", large())
  await server.start()
  await player.join()
  check("blocks", [player.block("2 0 2"), player.block("1 0 1"), player.block("0 0 1")])
  const chest = await player.open("2 0 2")
  check("counts in the chest", Object.values(chest.items).map((item) => item.replace(/\[.*\]/, "")))
  await chest.close()
  await player.break("2 0 2")
  await step(1)
  await server.stop()
  check("files without the chest", large())
  await server.start()
  await player.join()
  check("blocks without the chest", [player.block("2 0 2"), player.block("1 0 1"), player.block("0 0 1")])
})

test("world: commands say when it is saved", { timeout: 90_000 }, async ({ scene, player, server, step, check }) => {
  await scene.place({ "0 0 0": "stone" })
  const world = new SavedWorld(server.world)
  const placed = () => world.block(X, Y + 1, Z)
  const command = async (text: string) => {
    const before = player.messageKeys().length
    await player.command(text)
    await step(2)
    // What it writes is on the disk a little later.
    await sleep(1_000)
    return [text, ...player.messageKeys().slice(before)]
  }
  await player.hold("gold_block")
  check("turned on twice", [await command("save-on"), await command("save-on")])
  check("turned off twice", [await command("save-off"), await command("save-off")])
  await player.use("0 0 0", { face: "up" })
  for (let second = 0; second < 12; second++) {
    await sleep(1_000)
    await step(20)
  }
  check("in the file while saving is off", placed() === "gold_block")
  check("save all", await command("save-all"))
  check("save all at once", await command("save-all flush"))
  check("in the file after that", placed() === "gold_block")
  await player.break("0 1 0")
  await step(1)
  await server.stop()
  check("in the file after the stop", placed())
})
