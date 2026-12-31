import type { Context, Player } from "mpt"
import { at, box } from "./spawning.ts"

export const OBSIDIAN = "obsidian"

/**
 * A square floor around "0 1 0", where the TNT is, and the player west of it, out of reach of its power. Nothing of
 * obsidian is taken, so without other blocks the scene does not depend on the world's source.
 */
export async function arena(context: Context, blocks: Record<string, string> = {}, floor = OBSIDIAN): Promise<void> {
  const { scene, player } = context
  if (floor !== "air") await scene.floor(floor, { size: 21 })
  await scene.place({ "-9 0 0": OBSIDIAN, ...blocks })
  await player.moveTo("-8.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
}

export const slab = (state: string) => box(state, [-6, -3, -6], [6, 0, 6])

/** `/summon tnt` draws nothing and starts at rest. */
export const summon = ({ player }: Context, x: number, y: number, z: number, data = "") =>
  player.command(`summon tnt ${at(x, y, z)}${data && ` ${data}`}`)

export const stand = (player: Player, x: number) => player.command(`tp @s ${at(x, 1, 0.5)} -90 0`)

/** Where the server has each primed TNT, with all digits, in the order in which they came. */
export async function primed({ server }: Context): Promise<string[]> {
  const all = await server.entities("tnt")
  return all
    .toSorted((a, b) => a.id - b.id)
    .map((tnt) => `${tnt.pos.join(" ")} | ${tnt.velocity?.join(" ")} | fuse ${tnt.fuse} | ground ${tnt.ground}`)
}

/** Steps to each of these ticks, counted from now, and notes the TNT there. */
export async function follow(context: Context, ticks: readonly number[]): Promise<void> {
  let now = 0
  for (const tick of ticks) {
    await context.step(tick - now)
    now = tick
    context.check(`tick ${tick}`, await primed(context))
  }
}

export const upTo = (last: number) => Array.from({ length: last }, (_, index) => index + 1)

/** What the player is sent about primed TNT. */
export const sent = (player: Player) => player.saw("entity").filter((probe) => probe.entity.startsWith("tnt"))

export const heard = (player: Player) =>
  player.saw("sound").flatMap(({ tick, sound, volume, pitch, pos }) => (sound.includes(".step") ? [] : [`${tick} ${sound} ${volume} ${pitch} ${pos?.join(" ")}`]))

/** The `explode` packets. How many cells one takes hangs on the world's source, so it is only here when asked for. */
export const blasts = (player: Player, { cells = false } = {}) =>
  player.saw("effect").filter((probe) => probe.effect === "explosion").map(({ cells: taken, ...rest }) => (cells ? { ...rest, cells: taken } : rest))
