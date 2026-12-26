import { test } from "mpt"
import { type Compound, find, get, SavedWorld } from "mpt/saved"
import { square } from "./scenes.ts"

type Place = readonly [x: number, y: number, z: number]

/** A closed room of three by three chunks in one layer of sections. Its roof is the top of them, with the open sky above. */
const [FROM, TO] = [-16, 31]
const [FLOOR, ROOF] = [64, 79]
const CHUNKS = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z) => [x, z] as const))

/** One near each side of the chunk 0 0, and one in the corner towards the chunk 1 1. */
const TORCHES: Place[] = [[1, FLOOR + 1, 7], [14, FLOOR + 1, 7], [7, FLOOR + 1, 1], [7, FLOOR + 1, 14], [14, FLOOR + 1, 14]]
/** The second server takes those away and puts this one near the chunk 1 -1. */
const LATER: Place[] = [[24, FLOOR + 1, 1]]

const isInside = ([x, y, z]: Place): boolean => x > FROM && x < TO && z > FROM && z < TO && y > FLOOR && y < ROOF
/** The room is empty but for torches, so light goes everywhere by the shortest way. */
const blockLightAt = (place: Place, torches: readonly Place[]): number =>
  isInside(place) ? Math.max(0, ...torches.map((torch) => 14 - torch.reduce((way, at, axis) => way + Math.abs(at - place[axis]!), 0))) : 0

function sectionOf(chunk: Compound, y: number): Compound | undefined {
  return get(chunk, "sections", "list").find((section): section is Compound => get(section, "Y", "byte") === y)
}

function valueIn(section: Compound | undefined, name: string, index: number): number | undefined {
  const light = section && find(section, name)
  if (light?.type !== "bytes") return undefined
  return (light.value[index >> 1]! >> (4 * (index & 1))) & 15
}

/** Where the light of a chunk is not what its blocks give. A chunk that does not say that it has light may have none. */
function wrongLight(world: SavedWorld, torches: readonly Place[]): Record<string, string> {
  const wrong: Record<string, string> = {}
  for (const [chunkX, chunkZ] of CHUNKS) {
    const chunk = world.chunk(chunkX, chunkZ)!
    if (!hasLight(chunk)) continue
    const differences: string[] = []
    // The room, and the free section above it. Without a value vanilla takes the first as dark and the second as bright.
    for (const [bottom, withoutSky] of [[FLOOR, 0], [ROOF + 1, 15]] as const) {
      const section = sectionOf(chunk, bottom >> 4)
      for (let index = 0; index < 4096; index++) {
        const place: Place = [chunkX * 16 + (index & 15), bottom + (index >> 8), chunkZ * 16 + ((index >> 4) & 15)]
        const block = valueIn(section, "BlockLight", index) ?? 0
        const sky = valueIn(section, "SkyLight", index) ?? withoutSky
        const expected = blockLightAt(place, torches)
        if (block !== expected) differences.push(`${place.join(" ")} has ${block} from blocks instead of ${expected}`)
        if (sky !== withoutSky) differences.push(`${place.join(" ")} has ${sky} from the sky instead of ${withoutSky}`)
      }
    }
    if (differences.length) wrong[`${chunkX} ${chunkZ}`] = `${differences.length} places, ${differences[0]}`
  }
  return wrong
}

const hasLight = (chunk: Compound): boolean => {
  const flag = find(chunk, "isLightOn")
  return flag?.type === "byte" && flag.value === 1
}

/** From a place of the world to one of the scene, which begins at 1 64 1. */
const inScene = ([x, y, z]: Place): string => `${x - 1} ${y - 64} ${z - 1}`

test("light: torches taken away on one side of a border are gone on the other", { timeout: 90_000 }, async ({ scene, player, server, step, check }) => {
  const shell = square([FROM, TO], [FLOOR, ROOF], [FROM, TO]).map((text) => text.split(" ").map(Number) as unknown as Place).filter((place) => !isInside(place))
  await scene.place(Object.fromEntries([...shell.map((place) => [inScene(place), "stone"]), ...TORCHES.map((place) => [inScene(place), "torch"])]))
  await step(10)
  await server.stop()
  const world = new SavedWorld(server.world)
  check("wrong from the first server", wrongLight(world, TORCHES))
  await server.start()
  await player.join()
  for (const place of TORCHES) await player.command(`setblock ${place.join(" ")} air`)
  for (const place of LATER) await player.command(`setblock ${place.join(" ")} torch`)
  await step(10)
  await server.stop()
  check("wrong from the second server", wrongLight(world, LATER))
  await server.start()
  await player.join()
  // Only a chunk that has changed is saved again. This changes no light.
  for (const [x, z] of CHUNKS) await player.command(`setblock ${x * 16 + 8} ${FLOOR} ${z * 16 + 8} gold_block`)
  await step(10)
  await server.stop()
  check("wrong from the third server", wrongLight(world, LATER))
  check("chunks with light in the end", CHUNKS.filter(([x, z]) => hasLight(world.chunk(x, z)!)).length)
})
