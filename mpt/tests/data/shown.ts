import type { Player } from "mpt"
import type { Probe } from "../../src/protocol.ts"

type Seen = Extract<Probe, { kind: "entity" }>

/** When whom was shown, taken away or swung, in the order the client was told. */
export function shown(player: Player, ...changes: string[]) {
  const wanted = changes.length ? changes : ["appear", "disappear"]
  return (player.saw("entity") as Seen[]).filter((seen) => wanted.includes(seen.change)).map((seen) => `${seen.tick} ${seen.entity} ${seen.change}`)
}

/** One tick at a time: the harness client's answers leave it only between two calls of `step`. */
export async function ticks(step: (ticks?: number) => Promise<unknown>, count: number) {
  for (let i = 0; i < count; i++) await step(1)
}
