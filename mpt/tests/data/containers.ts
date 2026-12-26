import type { Context } from "mpt"
import { sorted } from "./answers.ts"

export type Stack = readonly [item: string, count?: number]

export const world = (pos: string): string => pos.split(" ").map((value, axis) => Number(value) + [1, 64, 1][axis]!).join(" ")

const ITEM = /\{Slot: (\d+)b,(?: components: \{.*?\}+,)? count: (\d+), id: "minecraft:(\w+)"\}/g

/** What lies in each of these blocks, such as `0 stone 5`. Takes one tick. */
export async function contents({ player, step }: Context, places: readonly string[]): Promise<string[]> {
  const before = player.messages().length
  for (const pos of places) await player.command(`data get block ${world(pos)} Items`)
  await step()
  return player.messages().slice(before).map((message) => [...sorted(message.replace(/^.*?: /s, "")).matchAll(ITEM)].map(([, slot, count, item]) => `${slot} ${item} ${count}`).join(", "))
}

/** The contents again in each tick in which something moved. */
export async function moves(context: Context, places: readonly string[], ticks: number): Promise<string[]> {
  const seen: string[] = []
  let last = ""
  for (let tick = 0; tick < ticks; tick++) {
    const now = (await contents(context, places)).join(" | ")
    if (now !== last) seen.push(`${tick}: ${now}`)
    last = now
  }
  return seen
}

export async function put({ player }: Context, pos: string, ...items: readonly Stack[]): Promise<void> {
  for (const [slot, [item, count = 1]] of items.entries()) await player.command(`item replace block ${world(pos)} container.${slot} with ${item} ${count}`)
}

export async function build({ scene, player }: Context, blocks: Record<string, string>): Promise<void> {
  await scene.floor("stone", { size: 17 })
  await scene.place(blocks)
  await player.moveTo("-2.5 1 0.5")
}
