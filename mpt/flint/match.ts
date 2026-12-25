import type { Items } from "../src/protocol.ts"
import type { Block, EntityCheck, Item } from "./spec.ts"
import { normalizeState } from "../src/blocks.ts"
import { blockText, snbt } from "./spec.ts"

const bare = (id: string): string => id.replace(/^minecraft:/, "")

/** A block as MPT writes it, without its data. */
export const stateOf = ({ id, properties }: Block): string => normalizeState(blockText({ id, properties }))

const SLOTS: Record<string, { index: number; command: string }> = {
  off_hand: { index: 40, command: "weapon.offhand" },
  helmet: { index: 39, command: "armor.head" },
  chestplate: { index: 38, command: "armor.chest" },
  leggings: { index: 37, command: "armor.legs" },
  boots: { index: 36, command: "armor.feet" },
  ...Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`hotbar${index + 1}`, { index, command: `hotbar.${index}` }])),
}

export function slotOf(name: string): { index: number; command: string } {
  const slot = SLOTS[name]
  if (!slot) throw new Error(`Flint has no slot "${name}"`)
  return slot
}

export const EMPTY = "empty"

export function heldIn({ items }: Items, slot: string): string {
  const found = items.find((each) => each.slot === slotOf(slot).index)
  return found ? `${found.count} ${bare(found.item)}` : EMPTY
}

export const stackText = (item: Item | undefined): string => (item && item.count > 0 && bare(item.id) !== "air" ? `${item.count} ${bare(item.id)}` : EMPTY)

/** NBT as one text: `true` is `1b`, a string has no quotes around it, and spaces between values do not count. */
export function plainNbt(text: string): string {
  const inside = text.trim().replace(/^"(.*)"$/s, "$1").trim()
  if (/^true$/i.test(inside)) return "1b"
  if (/^false$/i.test(inside)) return "0b"
  return inside.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\s+/g, (_, quoted: string | undefined) => quoted ?? "")
}

export const wantedNbt = (value: unknown): string => plainNbt(typeof value === "string" ? value : snbt(value as Parameters<typeof snbt>[0]))

export interface EntityState {
  pos?: number[]
  look?: number[]
  nbt: Record<string, string | undefined>
}

export function entityProblem(check: EntityCheck, found: EntityState[]): { expected: string; actual: string } | undefined {
  if (!check.exists) return found.length ? { expected: "none", actual: `${found.length}` } : undefined
  if (check.count !== undefined && found.length !== check.count) return { expected: `${check.count}`, actual: `${found.length}` }
  if (found.length === 0) return { expected: "at least one", actual: "none" }
  for (const { pos, look, nbt } of found) {
    if (check.pos && (!pos || Math.hypot(...pos.map((value, axis) => value - check.pos![axis]!)) > check.distance)) {
      return { expected: `at ${check.pos.join(" ")}, up to ${check.distance} away`, actual: `at ${pos?.map((value) => +value.toFixed(3)).join(" ")}` }
    }
    if (check.look) {
      const turn = Math.abs((((look?.[0] ?? NaN) - check.look.yaw) % 360 + 540) % 360 - 180)
      const tilt = Math.abs((look?.[1] ?? NaN) - check.look.pitch)
      if (!(turn <= check.angle && tilt <= check.angle)) {
        return { expected: `looking ${check.look.yaw} ${check.look.pitch}`, actual: `looking ${look?.join(" ")}` }
      }
    }
    for (const [path, value] of Object.entries(check.nbt)) {
      const actual = nbt[path]
      if (actual === undefined || plainNbt(actual) !== wantedNbt(value)) {
        return { expected: `${path} ${wantedNbt(value)}`, actual: actual === undefined ? `no ${path}` : `${path} ${plainNbt(actual)}` }
      }
    }
  }
  return undefined
}
