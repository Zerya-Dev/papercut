import type { Context, Player } from "mpt"
import { answers } from "./answers.ts"
import { at } from "./spawning.ts"

export const one = (kind: string) => `@e[type=${kind},limit=1]`

const SHOWN = new Set(["appear", "passengers", "put-back", "hurt", "disappear", "event"])

/** Who sits on whom, what hurts and ends, and where the server itself put a player or a vehicle. */
export const rides = (player: Player) =>
  player.saw("entity").flatMap((probe: any) => {
    const { pos, yaw: _y, pitch: _p, head: _h, velocity: _v, ...rest } = probe
    if (DROPPED.test(probe.entity)) return []
    if (probe.change === "move") return probe.entity === player.name && pos ? [{ ...rest, pos }] : []
    if (probe.change === "put-back") return [{ ...rest, pos }]
    return SHOWN.has(probe.change) ? [rest] : []
  })

export const sounds = (player: Player) =>
  player.saw("sound").flatMap(({ tick, sound }) => (sound.includes("ambient") || sound.includes(".step") ? [] : [`${tick} ${sound}`]))

const round = (number: number) => Math.round(number * 1000) / 1000

/** Items and experience fly as the world's own random numbers have it, so no two runs agree about them. */
const DROPPED = /^(item|experience_orb)\b/

async function living({ server }: Context) {
  const all = await server.entities()
  return all.filter((entity) => entity.type !== "player" && !DROPPED.test(entity.type)).sort((a, b) => a.id - b.id)
}

/** Where the server has the mobs and who carries them, by numbers in the order in which they came. */
export async function places(context: Context, kinds?: readonly string[]): Promise<string[]> {
  const all = (await living(context)).filter((entity) => !kinds || kinds.includes(entity.type))
  const number = new Map(all.map((entity, index) => [entity.id, `${entity.type}#${index}`]))
  return all.map((entity) =>
    [number.get(entity.id), entity.pos.map(round).join(" "), entity.yaw !== undefined && `yaw ${round(entity.yaw)}`,
      entity.body !== undefined && `body ${round(entity.body)}`, entity.vehicle !== undefined && `on ${number.get(entity.vehicle) ?? "a player"}`]
      .filter(Boolean).join(" "))
}

/** The state of each mob's own source, so that a draw too many or too few shows. */
/**
 * What somebody who arrives has learned in the end: who is there, how long after the first of them, and whom each
 * carries. Entities are introduced in no particular order, so neither is the order of the lists on the way.
 */
export function arrival(probes: readonly any[]) {
  const entities = probes.filter((probe) => probe.kind === "entity")
  const appeared = entities.filter((probe) => probe.change === "appear")
  const first = Math.min(...appeared.map((probe) => probe.tick))
  const carries = new Map(entities.filter((probe) => probe.change === "passengers").map((probe) => [probe.entity, probe.passengers]))
  return {
    appeared: appeared.map((probe) => `${probe.entity} ${probe.pos.join(" ")} +${probe.tick - first}`).sort(),
    carries: [...carries].map(([vehicle, riders]) => `${vehicle}: ${riders.join(" ")}`).sort(),
  }
}

export const sources = async (context: Context) => (await living(context)).map((entity) => `${entity.type} ${entity.random ?? "unknown"}`)

export const data = (context: Context, selector: string, ...paths: string[]) =>
  answers(context, paths.map((path) => `data get entity ${selector} ${path}`))

export const tp = (player: Player, x: number, y: number, z: number, look = "0 0") => player.command(`tp ${player.name} ${at(x, y, z)} ${look}`)
