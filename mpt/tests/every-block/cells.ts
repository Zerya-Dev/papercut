import type { Context, Player } from "mpt"

export type Pos = readonly [x: number, y: number, z: number]
export type Blocks = Record<string, string>

export const at = ([x, y, z]: Pos): string => `${x} ${y} ${z}`
export const plus = ([x, y, z]: Pos, [dx, dy, dz]: Pos): Pos => [x + dx, y + dy, z + dz]

export const SIDES = {
  down: [0, -1, 0],
  up: [0, 1, 0],
  north: [0, 0, -1],
  south: [0, 0, 1],
  west: [-1, 0, 0],
  east: [1, 0, 0],
} as const satisfies Record<string, Pos>

export type Side = keyof typeof SIDES

export const SIDE_NAMES = Object.keys(SIDES) as Side[]

/** The corner of the scene in the world, for commands. */
const CORNER: Pos = [1, 64, 1]

/** The most blocks that one command may look at, by a rule of the game. */
const MOST_FILLED = 32768

/** Changes the blocks of a box as the command `fill` does, one slab after another where the box is too large for one command. */
export async function fill(player: Player, from: Pos, to: Pos, block: string, filter?: string): Promise<void> {
  const layer = (to[0] - from[0] + 1) * (to[2] - from[2] + 1)
  const height = Math.floor(MOST_FILLED / layer)
  for (let y = from[1]; y <= to[1]; y += height) {
    const low = at(plus([from[0], y, from[2]], CORNER))
    const high = at(plus([to[0], Math.min(y + height - 1, to[1]), to[2]], CORNER))
    await player.command(`fill ${low} ${high} ${block}${filter ? ` replace ${filter}` : ""}`)
  }
}

/** What a player still sees at places that should be empty by now. */
export const leftAt = (player: Player, places: readonly Pos[]): string =>
  [...new Set(places.map((pos) => player.block(at(pos))))].filter((state) => state !== "air").sort().join(" ") || "nothing"

export type Doing = Pick<Context, "scene" | "player" | "step" | "check">
