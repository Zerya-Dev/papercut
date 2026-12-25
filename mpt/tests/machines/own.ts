import { connectWires } from "../../src/wires.ts"
import type { Blocks } from "./turned.ts"

type Triple = [number, number, number]

const layer = (y: number, cells: Blocks): Blocks =>
  Object.fromEntries(Object.entries(cells).map(([cell, state]) => [cell.replace(" ", ` ${y} `), state]))

const each = (state: string, cells: string[]): Blocks => Object.fromEntries(cells.map((cell) => [cell, state]))

const row = (length: number, cell: (index: number) => string): string[] => Array.from({ length }, (_, index) => cell(index))

/** What is on `y`, each on a block below it. */
const on = (block: string, y: number, cells: Blocks): Blocks => ({ ...layer(y - 1, each(block, Object.keys(cells))), ...layer(y, cells) })

// The front moves when the piston behind pushes it, then the front pulls the rest after it. One half is of slime and one
// of honey, so that the feet pass each other.
export const walker: Blocks = {
  ...layer(0, each("stone", row(42, (index) => `${(index >> 1) - 4} ${index % 2}`))),
  "0 3 0": "observer[facing=west]", "1 3 0": "sticky_piston[facing=east]", "2 3 0": "slime_block", "3 3 0": "slime_block",
  "0 3 1": "honey_block", "1 3 1": "honey_block", "2 3 1": "sticky_piston[facing=west]", "3 3 1": "observer[facing=east]",
  "2 2 0": "slime_block", "3 2 0": "slime_block", "3 1 0": "oak_planks",
  "0 2 1": "honey_block", "1 2 1": "honey_block", "0 1 1": "oak_planks",
  ...layer(1, each("white_wool", ["5 0", "6 0", "7 0", "8 0", "10 0", "12 0"])),
  "15 1 0": "obsidian", "15 1 1": "obsidian", "-3 1 0": "obsidian", "-3 1 1": "obsidian",
}

// The left half goes two blocks far: its front piston is pushed by another one, and fetches the half with a short pulse
// after that one has gone back.
export const door: Blocks = connectWires({
  ...layer(0, each("obsidian", row(6, (index) => `${index + 2} 0`))),
  ...layer(4, each("obsidian", row(6, (index) => `${index + 2} 0`))),
  ...Object.fromEntries([1, 2, 3].flatMap((y) => [[`2 ${y} 0`, "slime_block"], [`3 ${y} 0`, "oak_planks"], [`7 ${y} 0`, "slime_block"]])),
  "0 2 0": "sticky_piston[facing=east]", "1 2 0": "sticky_piston[facing=east]", "8 2 0": "sticky_piston[facing=west]",
  ...on("stone", 2, { "-2 0": "redstone_wire", "-1 0": "repeater[facing=west]", "10 0": "redstone_wire", "9 0": "repeater[facing=east]" }),
  ...on("stone", 3, {
    "-3 6": "lever[face=floor,facing=north]", "-1 6": "repeater[facing=west,delay=3]", "1 6": "repeater[facing=west,delay=2]",
    "3 6": "repeater[facing=west,delay=4]", "5 6": "repeater[facing=west,delay=2]", "6 5": "comparator[facing=south,mode=subtract]",
    "0 4": "repeater[facing=south]", "-2 5": "repeater[facing=south]", "-4 3": "repeater[facing=west]",
    ...each("redstone_wire", [
      "-2 6", "0 6", "2 6", "4 6", "6 6", "7 6", "8 6", "9 6", "10 6", "10 5", "10 4", "10 3", "10 2", "10 1",
      "4 5", "5 5", "6 4", "6 3", "5 3", "4 3", "3 3", "2 3", "2 2", "0 5", "0 3", "1 3", "-2 4", "-2 3", "-2 2", "-2 1",
      "2 7", "2 8", "1 8", "0 8", "-1 8", "-2 8", "-3 8", "-4 8", "-5 8", "-5 7", "-5 6", "-5 5", "-5 4", "-5 3", "-3 3",
    ]),
  }),
  ...on("obsidian", 3, each("redstone_wire", ["1 1", "2 1"])),
})

const isOnStone = ([pos, state]: [string, string]) => state.startsWith("redstone_wire") && door[below(pos)] === "stone"

const below = (pos: string) => pos.replace(/ (-?\d+) /, (_, y) => ` ${Number(y) - 1} `)

/** The door in a gate, with lamps under its wires that show where the signal is. */
export const litDoor: Blocks = {
  ...door,
  ...each("redstone_lamp", Object.entries(door).filter(isOnStone).map(([pos]) => below(pos))),
  // Obsidian where slime passes, because slime would take other blocks of the gate with it.
  ...each("crying_obsidian", [1, 2, 3].flatMap((y) => [2, 3, 7].map((x) => `${x} ${y} -1`))),
  ...each("quartz_pillar", [1, 2, 3].flatMap((y) => [1, 8].map((x) => `${x} ${y} -1`))),
  ...each("quartz_bricks", [0, 4].flatMap((y) => row(8, (x) => `${x + 1} ${y} -1`))),
  ...each("quartz_slab[type=bottom]", row(6, (x) => `${x + 2} 5 -1`)),
  ...each("gold_block", ["1 5 -1", "8 5 -1"]),
}

const OPPOSITE: Record<string, string> = { north: "south", south: "north", east: "west", west: "east" }

/** The same, turned half around the middle between -3 and 6 and between 0 and 2. */
function facingBack(blocks: Blocks): Blocks {
  const turn = ([x, y, z]: Triple) => `${3 - x} ${y} ${2 - z}`
  return Object.fromEntries(
    Object.entries(blocks).map(([pos, state]) => [turn(pos.split(" ").map(Number) as Triple), state.replace(/(?<=facing=)\w+/, (side) => OPPOSITE[side]!)]),
  )
}

// The slime that pushes the shuttle aside does not stick to its honey. The delay makes it push during the last pulse of
// one observer, which then gives no other pulse, so only the piston that looks the other way starts.
const end: Blocks = {
  ...layer(1, {
    ...each("obsidian", ["6 1", "6 0", "6 -1", "6 -2", "6 -3"]), ...each("stone", ["6 -4", "6 -5", "5 -5", "5 -4", "5 -3"]),
    "5 -1": "slime_block", "5 -2": "sticky_piston[facing=south]",
  }),
  ...layer(2, {
    ...each("redstone_wire", ["6 0", "6 -1", "6 -5", "5 -5", "5 -4", "5 -3"]),
    "6 -2": "repeater[facing=south]", "6 -3": "repeater[facing=south]", "6 -4": "repeater[facing=south,delay=2]",
  }),
}

export const shuttle: Blocks = connectWires({
  ...end, ...facingBack(end),
  "-1 1 0": "observer[facing=west]", "0 1 0": "sticky_piston[facing=east]", "1 1 0": "honey_block", "2 1 0": "honey_block", "2 2 0": "redstone_block",
  "-1 1 1": "honey_block", "0 1 1": "honey_block", "1 1 1": "sticky_piston[facing=west]", "2 1 1": "observer[facing=east]", "-1 2 1": "redstone_block",
})

// Twelve comparators in a ring keep the signal, and the dust at both ends takes a little of it each time. The two pistons
// at the end of the dust want to push into the same place, so the order of the dust decides.
export const fader: Blocks = connectWires({
  ...on("stone", 3, {
    "-2 1": "stone_button[face=floor,facing=north]",
    ...each("comparator[facing=west]", row(6, (x) => `${x} 0`)), ...each("comparator[facing=east]", row(6, (x) => `${x} 2`)),
    ...each("redstone_wire", ["-1 0", "-1 1", "-1 2", "6 0", "6 1", "6 2", "13 -1", "13 0", "13 1", "13 2", "13 3", "9 10"]),
    ...each("repeater[facing=north,delay=4]", row(8, (z) => `9 ${z + 2}`)),
  }),
  ...on("redstone_lamp", 3, each("redstone_wire", row(6, (x) => `${x + 7} 1`))),
  "14 2 -1": "sticky_piston[facing=south]", "14 2 0": "white_wool", "14 2 2": "white_wool", "14 2 3": "sticky_piston[facing=north]",
  "10 2 10": "sticky_piston[facing=east]", "11 2 10": "slime_block", "11 2 11": "slime_block", "11 1 10": "slime_block", "11 2 9": "slime_block",
  ...Object.fromEntries(row(8, (x) => `${x + 12} 2 10`).map((pos) => [pos, "white_wool"])),
})
