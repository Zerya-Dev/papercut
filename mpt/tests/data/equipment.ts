import type { Context, Player } from "mpt"
import { answers } from "./answers.ts"

export const SLOTS = ["weapon.mainhand", "weapon.offhand", "armor.head", "armor.chest", "armor.legs", "armor.feet", "armor.body", "saddle"] as const

export const one = (kind: string) => `@e[type=${kind},limit=1]`

/** The whole NBT of these fields of the first mob of a kind. */
export const data = (context: Context, kind: string, names: readonly string[] = ["equipment", "drop_chances"]) =>
  answers(context, names.map((name) => `data get entity ${one(kind)} ${name}`))

const SHOWN = new Set(["appear", "equip", "event", "flags", "hurt", "disappear", "state"])

/** What a client learned about one entity, beside where it is and looks. */
export const learned = (player: Player, mob: string) =>
  player.saw("entity").flatMap(({ pos: _, yaw: _y, pitch: _p, head: _h, velocity: _v, ...probe }: any) =>
    probe.entity === mob && SHOWN.has(probe.change) ? [probe] : [])

export const sounds = (player: Player) =>
  player.saw("sound").flatMap(({ tick, sound, pitch, volume }) => (sound.includes("ambient") || sound.includes("step") ? [] : [{ tick, sound, pitch, volume }]))

/** Items that lie or have lain somewhere, as place and stack, in an order that does not depend on their numbers. */
export function dropped(player: Player): string[] {
  const places = new Map<string, number[]>()
  const stacks = new Map<string, string>()
  for (const probe of player.saw("entity") as any[]) {
    if (probe.change === "appear" && probe.type === "item") places.set(probe.entity, probe.pos)
    if (probe.change === "equip" && probe.slot === "item" && probe.item) stacks.set(probe.entity, `${probe.count ?? 1} ${probe.item}`)
  }
  return [...places].map(([name, pos]) => `x ${Math.round(pos[0]!)}: ${stacks.get(name) ?? "nothing"}`).sort()
}

/** The state of the mob's own source, so that a draw too many or too few shows. */
export const source = async ({ server }: Context, kind: string) => (await server.entities(kind)).map((entity) => entity.random ?? "unknown")
