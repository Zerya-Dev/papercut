import type { Context, Player, Window } from "mpt"

export const POS = "2 1 0"
export const AT = "3 65 1"
export const WEST = { face: "west", at: "0 0.5 0.5" } as const

export type Items = Record<string, readonly [item: string, count?: number]>

export interface Scene extends Pick<Context, "scene" | "step"> {
  player: Player
}

/** A survival player in front of a block. `items` are places of `/item`: `container.0`, or `hotbar.0` of the player. */
export async function before({ scene, player, step }: Scene, block: string, items: Items = {}, more: Record<string, string> = {}): Promise<void> {
  await scene.floor("stone", { size: 17 })
  await scene.place({ [POS]: block, ...more })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true, yaw: 0, pitch: 0 })
  await fill(player, items)
  await step()
}

export const FULL_BAG: Items = { "inventory.*": ["stick", 64], "hotbar.*": ["stick", 64] }

export async function fill(player: Player, items: Items): Promise<void> {
  for (const [place, [item, count = 1]] of Object.entries(items)) {
    await player.command(`item ${place.endsWith("*") ? "fill" : "replace"} ${place.startsWith("container") ? `block ${AT}` : "entity @s"} ${place} with ${item} ${count}`)
  }
}

/** Uses a block and tells whether that opened a window. */
export async function opens({ player, step }: Scene, pos = POS): Promise<string> {
  const had = player.saw("window").filter(({ change }) => change === "open").length
  await player.use(pos, WEST)
  await step()
  const now = player.window()
  return now && player.saw("window").filter(({ change }) => change === "open").length > had ? `${now.type} ${now.title}` : "nothing"
}

export const seen = (player: Player, window?: Window) => ({ window: player.window() ? window?.items : "closed", player: player.inventory })
export const dropped = (player: Player): string[] => player.entities("item").map(({ equipment }) => equipment.item!).sort()
export const sounds = (player: Player): string[] => player.saw("sound").map(({ tick, sound }) => `${tick} ${sound}`).filter((sound) => /open|close|lock/.test(sound))

export type Click = readonly [slot: number | string, button?: number, input?: "pickup" | "quick_move" | "swap" | "clone" | "throw" | "quick_craft"]

/** What everybody has after each click. */
export async function clicked({ player, step }: Scene, window: Window, clicks: readonly Click[]): Promise<Record<string, unknown>> {
  const after: Record<string, unknown> = {}
  for (const [index, [slot, button = 0, input = "pickup"]] of clicks.entries()) {
    await window.click(slot, { button, input })
    await step()
    after[`${index + 1}: ${input} ${button} on ${slot}`] = JSON.stringify(seen(player, window))
  }
  return after
}
