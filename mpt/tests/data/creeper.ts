import type { Context, Player } from "mpt"
import { CANNOT_WALK } from "./mobs.ts"
import { at, box } from "./spawning.ts"

export type Attacked = "creeper" | "zombie"

/** Everything that stands, in the order in which it came, and whom each of them fights. */
export async function fighting({ server }: Context): Promise<string> {
  const all = (await server.entities()).toSorted((a, b) => a.id - b.id)
  const name = (id: number) => (id === 0 ? "nobody" : (all.find((entity) => entity.id === id)?.type ?? "the player"))
  return all
    .filter((entity) => entity.targets)
    .map((mob) => `${mob.type}: ${name(mob.target!)} [${mob.targets!.join(" ")}]`)
    .join("; ")
}

/** The ticks of the next `ticks` at whose end somebody fights somebody else than before. */
export async function changes(context: Context, ticks: number): Promise<string[]> {
  const seen: string[] = []
  let last = ""
  for (let tick = 1; tick <= ticks; tick++) {
    await context.step(1)
    const now = await fighting(context)
    if (now !== last) seen.push(`${tick} ${now}`)
    last = now
  }
  return seen
}

export async function field({ scene }: Context, blocks: Record<string, string> = {}): Promise<void> {
  await scene.floor("obsidian", { size: 25 })
  await scene.place(blocks)
}

export const WALL = box("obsidian", [3, 1, -6], [3, 3, 6])

export const hit = ({ player }: Context, mob: Attacked, by: string) =>
  player.command(`damage @e[type=${mob},limit=1,sort=arbitrary] 1 mob_attack by ${by}`)

export async function still({ scene }: Context, mob: Attacked | "skeleton" | "goat", x: number, z = 0.5, data = CANNOT_WALK): Promise<string> {
  return scene.spawn(mob, `${x} 1 ${z}`, `{${data}}`, { seed: "1" })
}

export { at }

/**
 * What a player is sent and hears, in the order in which it came. Without steps, ambient sounds, where anybody walks and
 * looks, dropped items, which fly at random, and what a player hears about itself only sometimes: its full health and,
 * beside the push of an explosion, its velocity.
 */
export const news = (player: Player) =>
  player.saw("entity", "sound", "effect", "health").flatMap((probe): unknown[] => {
    if (probe.kind === "sound") return /\.step|ambient/.test(probe.sound) ? [] : [probe]
    if (probe.kind === "health") return probe.health === 20 ? [] : [probe]
    if (probe.kind !== "entity") return [probe]
    if (probe.change === "move" || probe.entity.startsWith("item")) return []
    const itself = probe.entity === player.name
    if (itself && (probe.change === "velocity" || (probe.change === "state" && probe.health === 20))) return []
    const { yaw, pitch, head, ...rest } = probe as typeof probe & { yaw?: number; pitch?: number; head?: number }
    return [rest]
  })

async function creepers({ server }: Context): Promise<string> {
  const all = (await server.entities("creeper")).toSorted((a, b) => a.id - b.id)
  return all.map((one) => `swell ${one.swell}${one.goals!.includes("swell") ? " in the goal" : ""}`).join("; ") || "gone"
}

/** How far every creeper has swelled after each of the next ticks, and whether it does so by its goal. */
export async function swelling(context: Context, ticks: number, each: () => Promise<string | undefined> = async () => undefined): Promise<string[]> {
  const seen: string[] = []
  for (let tick = 1; tick <= ticks; tick++) {
    await context.step(1)
    const more = await each()
    seen.push(`${tick} ${await creepers(context)}${more ? ` | ${more}` : ""}`)
  }
  return seen
}

export async function where({ server }: Context): Promise<string> {
  const [one] = await server.entities("creeper")
  return one ? `${one.pos.join(" ")} ground ${one.ground} health ${one.health}` : "gone"
}
