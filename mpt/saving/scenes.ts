/** Blocks that stay as they are without a neighbour, with states that are the default and others that are not. */
export const STATES = [
  "stone",
  "oak_log[axis=y]",
  "oak_log[axis=x]",
  "hopper[enabled=true,facing=down]",
  "hopper[enabled=true,facing=west]",
  "redstone_lamp[lit=false]",
  "glass",
  "gold_block",
  "observer[facing=south,powered=false]",
  "observer[facing=up,powered=false]",
  "smooth_stone_slab[type=bottom,waterlogged=false]",
  "smooth_stone_slab[type=double,waterlogged=false]",
  "smooth_stone_slab[type=top,waterlogged=true]",
  "oak_leaves[distance=7,persistent=true,waterlogged=false]",
  "barrel[facing=north,open=false]",
  "deepslate[axis=z]",
  "white_wool",
  "crafting_table",
]

type Range = readonly [from: number, to: number]

export function square([x1, x2]: Range, [y1, y2]: Range, [z1, z2]: Range): string[] {
  const places: string[] = []
  for (let y = y1; y <= y2; y++) for (let z = z1; z <= z2; z++) for (let x = x1; x <= x2; x++) places.push(`${x} ${y} ${z}`)
  return places
}
