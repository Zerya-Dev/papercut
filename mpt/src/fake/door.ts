import type { Blocks } from "./schematics.ts"

const floor = [0, 1, 2, 3, 4, 5].flatMap((x) => [0, 1, 2].map((z) => [`${x} 0 ${z}`, "stone"]))

/** A lever moves two blocks through repeaters, and observers that watch them light two lamps. */
export const DOOR: Blocks = {
  ...Object.fromEntries(floor),
  "0 1 1": "lever[face=floor,facing=east,powered=false]",
  "1 1 1": "redstone_wire[east=side,north=none,power=0,south=side,west=side]",
  "1 1 2": "redstone_wire[east=side,north=side,power=0,south=none,west=none]",
  "2 1 1": "repeater[delay=1,facing=west,locked=false,powered=false]",
  "2 1 2": "repeater[delay=3,facing=west,locked=false,powered=false]",
  "3 1 1": "sticky_piston[extended=false,facing=east]",
  "3 1 2": "sticky_piston[extended=false,facing=up]",
  "4 1 1": "oak_planks",
  "3 2 2": "glass",
  "4 2 1": "observer[facing=down,powered=false]",
  "2 2 2": "observer[facing=east,powered=false]",
  "4 3 1": "redstone_lamp[lit=false]",
  "1 2 2": "redstone_lamp[lit=false]",
}
