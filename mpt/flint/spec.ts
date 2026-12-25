import type { Pos } from "../src/protocol.ts"
import { Failure } from "../src/failure.ts"

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type Fields = Record<string, Json>

/** A test in one form, whichever of Flint's spellings the file uses. */
export interface Spec {
  region: [Pos, Pos]
  world: World
  player: { items: [slot: string, item: Item][]; hotbar: number; mode: Mode }
  /** By Flint's tick, and inside a tick in the order of the file. */
  timeline: Map<number, Entry[]>
  lastTick: number
}

export type Mode = "survival" | "creative" | "adventure" | "spectator"

export interface World {
  time: string
  weather: string
  rules: Record<string, string>
}

export interface Block {
  id: string
  properties: Record<string, string>
  nbt?: Fields
}

export interface Item {
  id: string
  count: number
  components: Record<string, string>
}

export type Entry =
  | { do: "place"; blocks: { pos: Pos; block: Block }[] }
  | { do: "fill"; from: Pos; to: Pos; block: Block }
  | { do: "summon"; alias: string; type: string; pos: Pos; nbt: Fields }
  | { do: "move"; alias: string; pos: Pos; look?: { yaw: number; pitch: number } }
  | { do: "interact"; item?: Item }
  | { do: "item"; slot: string; item?: Item }
  | { do: "select"; hotbar: number }
  | { do: "assert"; checks: Check[] }

export type Check =
  | { kind: "block"; pos: Pos; is: Block[] }
  | { kind: "slot"; slot: string; is?: Item }
  | { kind: "time"; time: number }
  | EntityCheck

export interface EntityCheck {
  kind: "entity"
  alias?: string
  type?: string
  exists: boolean
  count?: number
  pos?: Pos
  distance: number
  look?: { yaw: number; pitch: number }
  angle: number
  nbt: Fields
}

const AIR: Block = { id: "minecraft:air", properties: {} }

// What a test that names no rules gets, and what `reset` leaves behind. A test that names some gets vanilla's own
// values for the others.
export const QUIET = { "minecraft:spawn_mobs": "false", "minecraft:advance_time": "false", "minecraft:advance_weather": "false" }
const LIVELY = Object.fromEntries(Object.keys(QUIET).map((rule) => [rule, "true"]))

export function parseSpec(text: string): Spec {
  const test = object(JSON.parse(text) as Json)
  const setup = object(test.setup ?? {})
  const player = object(setup.player ?? {})
  const world = object(setup.world ?? {})
  const timeline = new Map<number, Entry[]>()
  for (const each of list(test.timeline)) {
    const fields = object(each)
    for (const at of Array.isArray(fields.at) ? fields.at : [fields.at!]) {
      const tick = Number(at)
      timeline.set(tick, [...(timeline.get(tick) ?? []), entry(fields)])
    }
  }
  return {
    region: list(object(setup.cleanup ?? {}).region).map(position) as [Pos, Pos],
    world: {
      time: String(world.time ?? "minecraft:day"),
      weather: String(world.weather ?? "clear"),
      rules: world.gamerules ? { ...LIVELY, ...texts(object(world.gamerules)) } : QUIET,
    },
    player: {
      items: Object.entries(object(player.inventory ?? {})).map(([slot, value]) => [slot, item(value)]),
      hotbar: Number(player.selected_hotbar ?? 1),
      mode: String(player.game_mode ?? player.gamemode ?? "Creative").toLowerCase() as Mode,
    },
    timeline,
    lastTick: Math.max(0, ...timeline.keys()),
  }
}

function entry({ at: _, do: action, ...fields }: Fields): Entry {
  switch (action) {
    case "place":
      return { do: "place", blocks: [{ pos: position(fields.pos), block: block(fields.block) }] }
    case "place_each":
      return { do: "place", blocks: list(fields.blocks).map(object).map(({ pos, block: is }) => ({ pos: position(pos), block: block(is) })) }
    case "remove":
      return { do: "place", blocks: [{ pos: position(fields.pos), block: AIR }] }
    case "fill": {
      const [from, to] = list(fields.region).map(position)
      return { do: "fill", from: from!, to: to!, block: block(fields.with) }
    }
    case "summon": {
      const { entity_alias, entity_type, pos, nbt, ...rest } = fields
      return { do: "summon", alias: String(entity_alias), type: String(entity_type), pos: position(pos), nbt: { ...object(nbt ?? {}), ...rest } }
    }
    case "tp":
      return { do: "move", alias: String(fields.entity_alias), pos: position(fields.pos), ...look(fields.rot) }
    case "interact":
      return { do: "interact", ...(fields.item && { item: item(fields.item) }) }
    case "set_slot":
      return {
        do: "item",
        slot: String(fields.slot),
        ...(fields.item && { item: { ...item(fields.item), count: Number(fields.count ?? 1) } }),
      }
    case "select_hotbar":
      return { do: "select", hotbar: Number(fields.slot) }
    case "assert":
      return { do: "assert", checks: list(fields.checks).map(object).map(check) }
    default:
      throw new Failure("unsupported", `Flint's action "${String(action)}" is new to MPT`)
  }
}

function check(fields: Fields): Check {
  if ("slot" in fields) {
    const none = fields.is == null || fields.is === "empty" || fields.is === "None"
    return { kind: "slot", slot: String(fields.slot), ...(!none && { is: item(fields.is) }) }
  }
  if ("time" in fields) return { kind: "time", time: Number(fields.time) }
  if (typeof fields.is === "object" && fields.is && fields.pos) {
    return { kind: "block", pos: position(fields.pos), is: (Array.isArray(fields.is) ? fields.is : [fields.is]).map(block) }
  }
  const { entity_alias, is, exists, count, pos, position_tolerance, rot, rotation_tolerance, ...nbt } = fields
  return {
    kind: "entity",
    ...(entity_alias != null && { alias: String(entity_alias) }),
    ...(is != null && { type: String(is) }),
    exists: exists !== false,
    ...(count != null && { count: Number(count) }),
    ...(pos && { pos: position(pos) }),
    distance: Number(position_tolerance ?? 0.25),
    ...look(rot),
    angle: Number(rotation_tolerance ?? 0.5),
    nbt,
  }
}

function look(rot: Json | undefined): { look?: { yaw: number; pitch: number } } {
  return rot ? { look: { yaw: Number(list(rot)[0]), pitch: Number(list(rot)[1]) } } : {}
}

function block(value: Json | undefined): Block {
  const { id, nbt, properties, ...rest } = object(value)
  return { id: String(id), properties: texts({ ...object(properties ?? {}), ...rest }), ...(nbt && { nbt: object(nbt) }) }
}

function item(value: Json | undefined): Item {
  if (typeof value === "string") return { id: value, count: 1, components: {} }
  const { id, count, ...components } = object(value)
  return { id: String(id), count: Number(count ?? 1), components: texts(components) }
}

const texts = (fields: Fields): Record<string, string> =>
  Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]))

function position(value: Json | undefined): Pos {
  const numbers = list(value).map(Number)
  if (numbers.length !== 3 || numbers.some(Number.isNaN)) throw new Failure("error", `not a position: ${JSON.stringify(value)}`)
  return numbers as Pos
}

function object(value: Json | undefined): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Failure("error", `not an object: ${JSON.stringify(value)}`)
  return value
}

function list(value: Json | undefined): Json[] {
  if (!Array.isArray(value)) throw new Failure("error", `not a list: ${JSON.stringify(value)}`)
  return value
}

// ---- As Minecraft's commands write them

export function blockText({ id, properties, nbt }: Block): string {
  const pairs = Object.entries(properties).map((pair) => pair.join("="))
  return `${id}${pairs.length ? `[${pairs.join(",")}]` : ""}${nbt ? snbt(nbt) : ""}`
}

export function itemText({ id, components }: Item): string {
  const pairs = Object.entries(components).map((pair) => pair.join("="))
  return pairs.length ? `${id}[${pairs.join(",")}]` : id
}

const RAW = /^(?:[{[].*|true|false|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?[bslfd])$/is

/** Flint writes typed numbers, lists and compounds as text, such as "1b", and every other text is a string. */
export function snbt(value: Json): string {
  if (typeof value === "string") return RAW.test(value.trim()) ? value : JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(snbt).join(",")}]`
  if (typeof value === "object" && value) return `{${Object.entries(value).map(([key, inside]) => `${key}:${snbt(inside)}`).join(",")}}`
  return String(value)
}
