import type { Context, Player } from "mpt"
import { answers } from "./answers.ts"

export type Kind = "sheep" | "chicken" | "pig" | "zombie"

/** It thinks but cannot walk, so nothing random moves it. */
export const CANNOT_WALK = "attributes:[{id:movement_speed,base:0}]"

export const one = (kind: Kind) => `@e[type=${kind},limit=1]`

/** In the sun a zombie burns at random. */
export const night = ({ player }: Context) => player.command("time set midnight")

export const fields = (context: Context, kind: Kind, names: readonly string[]) =>
  answers(context, names.map((name) => `data get entity ${one(kind)} ${name}`))

export async function told({ player, step }: Context, commands: readonly string[]): Promise<string[]> {
  const read: string[] = []
  for (const command of commands) {
    const before = player.messageKeys().length
    await player.command(command)
    await step(1)
    read.push(`${command} -> ${player.messageKeys().slice(before).join(" | ")}`)
  }
  return read
}

/** What can be compared without a seed: where a mob looks and when it makes a noise is random. */
export const about = (player: Player, mob: string) => [
  ...player.saw("entity").flatMap(({ yaw, pitch, head, ...probe }: any) =>
    probe.entity !== mob || (probe.change === "move" && !probe.pos && probe.ground === undefined) ? [] : [probe]),
  ...player.saw("sound").flatMap(({ tick, sound }) => (sound.includes("ambient") ? [] : [{ tick, sound }])),
]
