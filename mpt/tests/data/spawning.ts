import type { Context } from "mpt"
import { ORIGIN } from "../../src/room.ts"

/** The lowest layer of the world. Spawning picks a height from there up to the ground, so few tries are wasted. */
export const BOTTOM = -128

/** Commands count in the world, scenes from the origin. */
export const at = (x: number, y: number, z: number) => `${x + ORIGIN[0]} ${y + ORIGIN[1]} ${z + ORIGIN[2]}`

/** The blocks from one corner to the other, both inclusive. */
export function box(state: string, [x1, y1, z1]: number[], [x2, y2, z2]: number[]): Record<string, string> {
  const blocks: Record<string, string> = {}
  for (let x = x1!; x <= x2!; x++) {
    for (let y = y1!; y <= y2!; y++) for (let z = z1!; z <= z2!; z++) blocks[`${x} ${y} ${z}`] = state
  }
  return blocks
}

/**
 * Vanilla's world spawn is at 8 -64 8 and another server's may not be. No group from this chunk walks to within 24 of it.
 */
export const CHUNK: [number, number] = [3, 3]
const [LOW, HIGH] = [47, 62]

export const layer = (state: string, y = BOTTOM) => box(state, [LOW, y, LOW], [HIGH, y, HIGH])

/** A closed room that fills the chunk, with `height` blocks of air above its floor. */
export function room(height: number, floor = "stone"): Record<string, string> {
  const roof = BOTTOM + height + 1
  return {
    ...box("stone", [LOW, BOTTOM + 1, LOW], [HIGH, roof - 1, LOW]),
    ...box("stone", [LOW, BOTTOM + 1, HIGH], [HIGH, roof - 1, HIGH]),
    ...box("stone", [LOW, BOTTOM + 1, LOW + 1], [LOW, roof - 1, HIGH - 1]),
    ...box("stone", [HIGH, BOTTOM + 1, LOW + 1], [HIGH, roof - 1, HIGH - 1]),
    ...layer(floor),
    ...layer("stone", roof),
  }
}

/** Far enough above the chunk that only the other rules decide, and near enough that monsters come. */
export const overhead = ({ player }: Context) => player.command(`tp @s ${at(54, BOTTOM + 40, 54)}`)

export const midnight = ({ player }: Context) => player.command("time set midnight")

export interface Attempt {
  chunk?: [number, number]
  category?: Parameters<Context["server"]["spawnInChunk"]>[1]
  seed?: string
  times: number
  keep?: boolean
}

export async function spawning({ server, check }: Context, { chunk = CHUNK, category = "monster", seed = "1", times, keep }: Attempt): Promise<void> {
  const { mobs, random } = await server.spawnInChunk(chunk, category, { seed, times, ...(keep && { keep }) })
  check("mobs", mobs.map(({ time, kind, pos, yaw, is_baby }) => `${time}: ${is_baby ? "baby " : ""}${kind} at ${pos}, yaw ${yaw}`))
  check("the source", random)
}
