import type { Context, Player } from "mpt"

type Step = Context["step"]

/** Hurt and healed only by what the test is about. */
export async function survive(player: Player, step: Step, at: string): Promise<void> {
  await player.command("gamemode survival")
  await player.command("gamerule natural_health_regeneration false")
  await player.moveTo(at, { yaw: 0, pitch: 0, ground: true })
  await step(1)
}

/** Every full hit on this entity, and its kind. */
export const hits = (player: Player, entity = player.name) =>
  player.saw("entity").flatMap((seen) => (seen.entity === entity && seen.change === "hurt" ? [`${seen.tick} ${seen.damage}`] : []))

export const sounds = (player: Player, wanted: RegExp) =>
  player.saw("sound").flatMap(({ tick, sound }) => (wanted.test(sound) ? [`${tick} ${sound}`] : []))

/** The ticks in which others see it start and stop to burn. */
export function flames(player: Player, entity = player.name): string[] {
  let burns = false
  return player.saw("entity").flatMap((seen) => {
    if (seen.entity !== entity || seen.change !== "flags" || seen.flags.includes("on_fire") === burns) return []
    burns = !burns
    return [`${seen.tick} ${burns ? "burns" : "is out"}`]
  })
}

/** Air or frost, only in the ticks after which it changes in another way. */
export function bends(player: Player, what: "air" | "frost", entity = player.name): string[] {
  const seen = player.saw("entity").flatMap((probe) =>
    probe.entity === entity && probe.change === "state" && probe[what] !== undefined ? [{ tick: probe.tick, value: probe[what] }] : [])
  return seen.flatMap(({ tick, value }, index) => {
    const [before, after] = [seen[index - 1], seen[index + 1]]
    const straight = before && after && tick - before.tick === after.tick - tick && value - before.value === after.value - value
    return straight ? [] : [`${tick} ${value}`]
  })
}
