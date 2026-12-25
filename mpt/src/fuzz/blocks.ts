import type { Pos } from "../protocol.ts"
import { add, AIR, formatPos, parsePos } from "../blocks.ts"
import type { Blocks } from "../live/script.ts"

export type Pick = <T>(list: readonly T[]) => T

/** What a random scene is made of. */
export interface Part {
  name: string
  weight: number
  state?: (pick: Pick) => string
  /** The item that places it, when it has another name. */
  item?: string
}

export const FLAT = ["north", "south", "west", "east"] as const
export const FACES = [...FLAT, "up", "down"] as const

const flat = (name: string, ...more: ((pick: Pick) => string)[]) => (pick: Pick) =>
  `${name}[${[`facing=${pick(FLAT)}`, ...more.map((property) => property(pick))].join(",")}]`
const any = (name: string) => (pick: Pick) => `${name}[facing=${pick(FACES)}]`
const half = (pick: Pick) => `half=${pick(["top", "bottom"])}`
const door = (name: string) => flat(name, (pick) => `hinge=${pick(["left", "right"])}`, () => "half=lower")

export const PARTS: readonly Part[] = [
  { name: "stone", weight: 5 },
  { name: "glass", weight: 1 },
  { name: "oak_planks", weight: 1 },
  { name: "obsidian", weight: 1 },
  { name: "redstone_lamp", weight: 2 },
  { name: "redstone_block", weight: 1 },
  { name: "note_block", weight: 1 },
  { name: "slime_block", weight: 1 },
  { name: "honey_block", weight: 1 },
  { name: "redstone_wire", weight: 5, item: "redstone" },
  { name: "redstone_torch", weight: 1 },
  { name: "redstone_wall_torch", weight: 1, item: "redstone_torch", state: flat("redstone_wall_torch") },
  { name: "repeater", weight: 3, state: flat("repeater", (pick) => `delay=${pick([1, 1, 2, 3, 4])}`) },
  { name: "comparator", weight: 2, state: flat("comparator", (pick) => `mode=${pick(["compare", "subtract"])}`) },
  { name: "lever", weight: 4, state: flat("lever", (pick) => `face=${pick(["floor", "floor", "wall", "ceiling"])}`) },
  { name: "stone_button", weight: 1, state: flat("stone_button", (pick) => `face=${pick(["floor", "floor", "wall", "ceiling"])}`) },
  { name: "oak_button", weight: 1, state: flat("oak_button", (pick) => `face=${pick(["floor", "floor", "wall", "ceiling"])}`) },
  { name: "observer", weight: 2, state: any("observer") },
  { name: "piston", weight: 1, state: any("piston") },
  { name: "sticky_piston", weight: 1, state: any("sticky_piston") },
  { name: "oak_door", weight: 1, state: door("oak_door") },
  { name: "iron_door", weight: 1, state: door("iron_door") },
  { name: "oak_trapdoor", weight: 1, state: flat("oak_trapdoor", half) },
  { name: "iron_trapdoor", weight: 1, state: flat("iron_trapdoor", half) },
  { name: "oak_fence_gate", weight: 1, state: flat("oak_fence_gate") },
]

const HOLDS = new Set(["stone", "glass", "oak_planks", "obsidian", "redstone_lamp", "redstone_block", "note_block", "slime_block"])
const CLICKED = /^(lever|repeater|comparator|note_block|oak_(door|trapdoor|fence_gate))$|_button$/

export const nameOf = (state: string): string => state.replace(/\[.*/, "")
export const isClickable = (state: string): boolean => CLICKED.test(nameOf(state))

export function propertyOf(state: string, name: string): string | undefined {
  return new RegExp(`[[,]${name}=([^,\\]]*)`).exec(state)?.[1]
}

const STEPS: Record<string, Pos> = {
  north: [0, 0, -1],
  south: [0, 0, 1],
  west: [-1, 0, 0],
  east: [1, 0, 0],
  up: [0, 1, 0],
  down: [0, -1, 0],
}
const DOWN = STEPS.down!

/** Where a block needs something to hang on, or nothing if it stands by itself. */
function supportOf(state: string): Pos | undefined {
  const name = nameOf(state)
  const facing = STEPS[propertyOf(state, "facing") ?? "north"]!
  const behind: Pos = [0 - facing[0], 0 - facing[1], 0 - facing[2]]
  if (name === "redstone_wall_torch") return behind
  if (name === "lever" || name.endsWith("_button")) {
    const face = propertyOf(state, "face") ?? "wall"
    return face === "floor" ? DOWN : face === "ceiling" ? STEPS.up : behind
  }
  return /^(redstone_wire|redstone_torch|repeater|comparator)$/.test(name) || isDoor(state) ? DOWN : undefined
}

export const isDoor = (state: string): boolean => nameOf(state).endsWith("_door")
const isUpper = (state: string): boolean => propertyOf(state, "half") === "upper"

function stands(scene: Blocks, position: string, state: string): boolean {
  const at = (step: Pos) => scene[formatPos(add(parsePos(position), step))]
  if (isDoor(state)) {
    const other = at(isUpper(state) ? DOWN : STEPS.up!)
    if (!other || nameOf(other) !== nameOf(state) || isUpper(other) === isUpper(state)) return false
    if (isUpper(state)) return true
  }
  const support = supportOf(state)
  return !support || HOLDS.has(nameOf(at(support) ?? AIR))
}

/** Leaves out what hangs on nothing. A placed scene gets no updates, so such a block would stay until something moves. */
export function standing(scene: Blocks): Blocks {
  for (let current = scene; ; ) {
    const kept = Object.fromEntries(Object.entries(current).filter(([pos, state]) => stands(current, pos, state)))
    if (Object.keys(kept).length === Object.keys(current).length) return kept
    current = kept
  }
}
