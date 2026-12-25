import { type BlockKind, everyBlock, type Player, withProperties } from "mpt"
import { at, type Blocks, type Doing, plus, type Pos, SIDE_NAMES, SIDES } from "./cells.ts"

const OTHER_ITEMS: Record<string, string> = {
  beetroots: "beetroot_seeds",
  carrots: "carrot",
  cave_vines: "glow_berries",
  cocoa: "cocoa_beans",
  melon_stem: "melon_seeds",
  pitcher_crop: "pitcher_pod",
  potatoes: "potato",
  pumpkin_stem: "pumpkin_seeds",
  redstone_wire: "redstone",
  sweet_berry_bush: "sweet_berries",
  torchflower_crop: "torchflower_seeds",
  tripwire: "string",
  wheat: "wheat_seeds",
}

/** The item that places this block. A wall torch has none, it comes from the item of the torch. */
export const itemFor = ({ name, hasItem }: BlockKind): string | undefined => OTHER_ITEMS[name] ?? (hasItem ? name : undefined)

export interface Look {
  yaw: number
  pitch: number
}

const MOST_AT_ONCE = 8

/** Flies to a place in steps that the server accepts, and leaves the last one to the caller's next `step`. */
export async function flyTo({ player, step }: Pick<Doing, "player" | "step">, from: Pos, to: Pos, look: Look): Promise<void> {
  const distance = Math.hypot(...to.map((value, axis) => value - from[axis]!))
  const parts = Math.max(1, Math.ceil(distance / MOST_AT_ONCE))
  for (let part = 1; part <= parts; part++) {
    await player.moveTo(to.map((value, axis) => from[axis]! + ((value - from[axis]!) * part) / parts).join(" "), look)
    if (part < parts) await step()
  }
}

/** Where a test player begins. */
export const START: Pos = [-0.5, 2, -0.5]

/** The tip of a plant that grows takes a random age. */
const RANDOM_AGE = /^(kelp|twisting_vines|weeping_vines|cave_vines)$/

/** Says what is new at a place and around it: `itself[facing=west]; up: stone`, with the properties that are not as usual. */
export function describer(player: Player, before: Readonly<Blocks>): (pos: Pos, self: string) => string {
  const usual = new Map(everyBlock().map(({ name, state }) => [name, state]))
  const partsOf = (state: string) => state.split(/[[\],]/).filter(Boolean)
  const full = (state: string) => {
    const [name, ...properties] = partsOf(state)
    return withProperties(usual.get(name!)!, Object.fromEntries(properties.map((property) => property.split("=") as [string, string])))
  }
  const short = (state: string, self: string) => {
    const [name, ...properties] = partsOf(state)
    const known = new Set(partsOf(usual.get(name!)!))
    const special = properties.filter((property) => !known.has(property) && !(RANDOM_AGE.test(name!) && property.startsWith("age=")))
    return `${name === self ? "itself" : name}${special.length ? `[${special.join(",")}]` : ""}`
  }
  return (pos, self) => {
    const seen = [["here", pos] as const, ...SIDE_NAMES.map((side) => [side, plus(pos, SIDES[side])] as const)].flatMap(([where, place]) => {
      const now = player.block(at(place))
      return now === full(before[at(place)] ?? "air") ? [] : [where === "here" ? short(now, self) : `${where}: ${short(now, self)}`]
    })
    return seen.join("; ") || "nothing"
  }
}

/** Goes through rows and layers without a jump. The player keeps seeing a scene only if it stays within 4 chunks. */
export function wayPoint(index: number, { rows, inRow }: { rows: number; inRow: number }): { row: number; along: number; layer: number } {
  const layer = Math.floor(index / rows / inRow)
  const back = (value: number, count: number, isBack: boolean) => (isBack ? count - 1 - value : value)
  const number = back(index % (rows * inRow), rows * inRow, layer % 2 === 1)
  const row = Math.floor(number / inRow)
  return { row, along: back(number % inRow, inRow, row % 2 === 1), layer }
}

const LOOK: Look = { yaw: 120, pitch: 40 }

const EYES = 1.62

/** Where a player at `feet` has to look to see `point`. */
export function lookAt(feet: Pos, point: Pos): Look {
  const [dx, dy, dz] = [point[0] - feet[0], point[1] - feet[1] - EYES, point[2] - feet[2]]
  const degrees = (radians: number) => Math.round((radians * 180) / Math.PI * 1000) / 1000
  return { yaw: degrees(Math.atan2(-dx, dz)), pitch: degrees(-Math.atan2(dy, Math.hypot(dx, dz))) }
}

/** The cell that the player stands on at the start. */
const UNDER_START = "-1 1 -1"

type Click = [pos: Pos, options: { face: "up" | "down" | "north" | "south" | "west" | "east"; at: string }]

/**
 * Clicks once for every entry, each in a cell of its own, and gives what became of the cells in the next tick. From one
 * place the player reaches nine cells, 3 blocks apart, or 4 from north to south for those that need room there.
 */
export async function clickCells<Entry>(
  { scene, player, step, check }: Doing,
  entries: readonly Entry[],
  { room = 3, above = 2.6, look = LOOK, sneaks = false, risesFirst = false, hasControl = false, blocks, hold, click, self }: {
    room?: 3 | 4
    /** How high the feet are over the cells. From 2.6 the corners of a room of 4 can be clicked, but not the blocks below them. */
    above?: number
    look?: Look
    sneaks?: boolean
    /** For blocks two high: leaves the cell free that the player starts in, and flies straight up from there. */
    risesFirst?: boolean
    /** For blocks on which a click may do nothing: one more cell, in which it must place a stone on a stone. */
    hasControl?: boolean
    blocks: (entry: Entry, pos: Pos) => Blocks
    hold: (entry: Entry) => string
    click: (entry: Entry, pos: Pos) => Click
    self: (entry: Entry) => string
  },
): Promise<string[]> {
  const cellAt = (index: number) => {
    const { row, along, layer } = wayPoint(Math.floor(index / 9), { rows: 7, inRow: room === 3 ? 7 : 5 })
    const middle: Pos = [row * 9 - 28, layer * 6 + 1, along * room * 3 - 28]
    const inside = index % 9
    return { pos: plus(middle, [((inside % 3) - 1) * 3, 0, (Math.floor(inside / 3) - 1) * room]), stop: plus(middle, [0.5, above, 0.5]) }
  }
  let next = 0
  const nextCell = () => {
    if (risesFirst && at(cellAt(next).pos) === UNDER_START) next++
    return cellAt(next++)
  }
  const cells = entries.map((entry) => {
    const cell = nextCell()
    return { ...cell, placed: blocks(entry, cell.pos), item: hold(entry), click: click(entry, cell.pos), name: self(entry) }
  })
  if (hasControl) {
    const cell = nextCell()
    cells.push({ ...cell, placed: { [at(cell.pos)]: "stone" }, item: "stone", click: [cell.pos, { face: "up", at: "0.4 1 0.4" }], name: "stone" })
  }
  const placed: Blocks = Object.assign({}, ...cells.map((cell) => cell.placed))
  await scene.place(placed)
  if (sneaks) await player.sneak(true)
  const describe = describer(player, placed)
  const became: string[] = []
  let from = START
  if (risesFirst) {
    from = [START[0], 1 + above, START[2]]
    await flyTo({ player, step }, START, from, look)
    await step()
  }
  for (const group of Map.groupBy(cells, ({ stop }) => at(stop)).values()) {
    const { stop } = group[0]!
    await flyTo({ player, step }, from, stop, look)
    from = stop
    for (const { item, click: [clicked, options] } of group) {
      await player.hold(item)
      await player.use(at(clicked), options)
    }
    await step()
    became.push(...group.map(({ pos, name }) => describe(pos, name)))
  }
  if (hasControl) check("a stone clicked with a stone", became.pop())
  return became
}

export const tableOf = (names: string[], texts: string[]): Record<string, string> => Object.fromEntries(names.map((name, index) => [name, texts[index]!]))
