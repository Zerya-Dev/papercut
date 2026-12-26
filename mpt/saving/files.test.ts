import { randomBytes } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import { type Context, test } from "mpt"
import { byte, compound, find, get, int, linesOf, list, type Packing, SavedWorld, set, type Tag, text } from "mpt/saved"

/** A scene begins at this block of the world. */
const [X, Y, Z] = [1, 64, 1]

/** What a server works out from the blocks of a chunk, by a name that does not depend on the order of the sections. */
function workedOut(chunk: Tag): Record<string, string> {
  const values = Object.fromEntries(linesOf(chunk).filter(([path]) => /^(Heightmaps|isLightOn)/.test(path)))
  for (const section of get(chunk, "sections", "list")) {
    for (const [path, value] of linesOf(section)) if (/^(BlockLight|SkyLight|biomes)/.test(path)) values[`${get(section, "Y", "byte")} ${path}`] = value
  }
  return values
}

const LEAST = { "0 0 0": "stone", "1 3 0": "glowstone", "-3 1 -4": "oak_leaves[distance=7,persistent=true]", "5 -60 5": "stone", "3 90 7": "glass", "-20 4 9": "torch" }

/** The next server gets chunks with nothing but blocks, and saves the one at 0 0. Returns its values from before and after. */
async function leaveOut({ scene, player, server, step }: Context, look = async () => {}): Promise<[Record<string, string>, Record<string, string>]> {
  await scene.place({ ...LEAST, "-20 3 9": "stone" })
  await step(1)
  await server.stop()
  const world = new SavedWorld(server.world)
  const before = workedOut(world.chunk(0, 0)!)
  for (let x = -2; x <= 1; x++) {
    for (let z = -2; z <= 1; z++) {
      const chunk = world.chunk(x, z)
      if (!chunk) continue
      const { DataVersion, xPos, yPos, zPos } = Object.fromEntries(chunk.value) as Record<string, Tag>
      const sections = get(chunk, "sections", "list").flatMap((section) => {
        const states = find(section, "block_states")
        return states ? [compound({ Y: byte(get(section, "Y", "byte")), block_states: states })] : []
      })
      world.writeChunk(x, z, compound({ DataVersion: DataVersion!, status: text("minecraft:full"), xPos: xPos!, yPos: yPos!, zPos: zPos!, sections: list(sections) }))
    }
  }
  await server.start()
  await player.join()
  await look()
  // Only a chunk that has changed is saved again.
  for (const block of ["air", "stone"]) await player.command(`setblock ${X + 5} ${Y - 60} ${Z + 5} ${block}`)
  await step(1)
  await server.stop()
  return [before, workedOut(world.chunk(0, 0)!)]
}

// A server may leave out what it has not worked out, because the next one does it then. A wrong value would be believed.
test("chunk: the least that a file needs is enough", { timeout: 60_000 }, async (context) => {
  const { player, check } = context
  const [before, after] = await leaveOut(context, async () => check("blocks", Object.fromEntries(Object.keys(LEAST).map((pos) => [pos, player.block(pos)]))))
  check("wrong heights, light and biomes", Object.fromEntries(Object.entries(after).filter(([name, value]) => value !== before[name]).map(([name, value]) => [name, `${before[name]} -> ${value}`])))
})

test("chunk: heights and light that a file lacks are in it again", { timeout: 60_000 }, async (context) => {
  const [before, after] = await leaveOut(context)
  context.check("missing", Object.keys(before).filter((name) => !(name in after)))
  context.check("in the file", after)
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
