import type { Block } from "../model/block.ts"
import type { Box, Rgb } from "./faces.ts"

// Simple shapes for people without textures. They must show what changes: power, light, open and closed.

type Shape = [from: Rgb, to: Rgb][]

const CUBE: Shape = [[[0, 0, 0], [16, 16, 16]]]
const FLAT: Shape = [[[0, 0, 0], [16, 1, 16]]]
const PLATE: Shape = [[[0, 0, 0], [16, 2, 16]]]
const POST: Shape = [[[7, 0, 7], [9, 10, 9]]]
const POLE: Shape = [[[6, 0, 6], [10, 16, 10]]]
const PLANT: Shape = [[[4, 0, 4], [12, 11, 12]]]
const HALF: Shape = [[[0, 0, 0], [16, 8, 16]]]
const SMALL: Shape = [[[4, 0, 4], [12, 8, 12]]]

const SHAPES: [RegExp, Shape][] = [
  [/^(redstone_wire|tripwire|.*rail|.*_carpet|lily_pad|leaf_litter|pink_petals|wildflowers)$/, FLAT],
  [/^(repeater|comparator|.*pressure_plate|.*trapdoor|snow)$/, PLATE],
  [/(torch|candle|end_rod|lightning_rod)$/, POST],
  [/(fence|_wall|_bars|_pane|chain|bamboo)$/, POLE],
  [/(sapling|flower|tulip|fern|grass|bush|mushroom|roots|wheat|carrots|potatoes|_sign|banner)$/, PLANT],
  [/(_slab|_bed|daylight_detector|stonecutter)$/, HALF],
  [/(_head|_skull|_button|lantern|flower_pot|_pot|bell)$/, SMALL],
]

const COLORS: [RegExp, number][] = [
  [/redstone_lamp/, 0x8a5a35],
  [/redstone|repeater|comparator/, 0x7d3a34],
  [/water|ice/, 0x4d7fc4],
  [/lava|fire|magma/, 0xd8742c],
  [/slime|lime/, 0x7dbb62],
  [/honey|gold|yellow|hay/, 0xdcb242],
  [/iron|quartz|white|snow|calcite|bone/, 0xd5d8d6],
  [/diamond|cyan|prismarine|warped/, 0x5fb8b0],
  [/emerald|green|cactus|leaves|grass|vine|moss|fern/, 0x679352],
  [/copper|terracotta|orange|brick(?!s)/, 0xb8714f],
  [/deepslate|blackstone|black|obsidian|coal|gray_|tinted/, 0x6b6e76],
  [/nether|crimson|red_/, 0x96403d],
  [/purp|amethyst|chorus|magenta|end_portal/, 0x9a72b8],
  [/blue|lapis/, 0x4760b4],
  [/pink|cherry/, 0xdd9db4],
  [/sand|end_stone|birch|glowstone/, 0xd6c898],
  [/stone|andesite|gravel|cobble|tuff|piston|observer|dispenser|dropper|furnace|lever|anvil/, 0x8f9391],
  [/oak|spruce|jungle|acacia|mangrove|bamboo|wood|log|planks|chest|barrel|dirt|mud|crafting|note_block/, 0xa07c50],
  [/glass/, 0xc4dbdd],
]

const GLOW: Rgb = [1, 0.84, 0.45]
const POWER: Rgb = [0.95, 0.23, 0.18]
const TRANSPARENT = /glass|water|(^|_)ice$|slime_block|honey_block|leaves|portal|barrier|structure_void|^light$/

export interface SimpleShape {
  boxes: Box[]
  transparent: boolean
}

export function simpleShape({ name, props }: Block): SimpleShape {
  const color = tinted(colorOf(name), props)
  return { boxes: (partsOf(name, props)).map(([from, to]) => ({ from: scaled(from), to: scaled(to), color })), transparent: TRANSPARENT.test(name) }
}

function partsOf(name: string, props: Record<string, string>): Shape {
  if (name === "lever") return [[[5, 0, 4], [11, 3, 12]], props.powered === "true" ? [[7, 3, 3], [9, 9, 6]] : [[7, 3, 10], [9, 9, 13]]]
  if (name === "water" || name === "lava") return [[[0, 0, 0], [16, Math.max(2, 14 - Number(props.level ?? 0) * 1.7), 16]]]
  if (name.endsWith("_door")) return [doorPanel(props)]
  if (name.endsWith("_stairs")) return [[[0, 0, 0], [16, 8, 16]], against(props.facing, 8)]
  if (name.endsWith("piston") && props.extended === "true") return [facingBox(props.facing, 0, 12)]
  if (name === "piston_head") return [facingBox(props.facing, 12, 16), rod(props.facing)]
  if (name.endsWith("_slab") && props.type === "double") return CUBE
  if (name.endsWith("_slab") && props.type === "top") return [[[0, 8, 0], [16, 16, 16]]]
  return SHAPES.find(([pattern]) => pattern.test(name))?.[1] ?? CUBE
}

function doorPanel({ facing = "north", open, hinge }: Record<string, string>): Shape[number] {
  const clockwise = ["north", "east", "south", "west"]
  const turn = open !== "true" ? 0 : hinge === "right" ? 3 : 1
  const behind = { north: "south", east: "west", south: "north", west: "east" }[clockwise[(clockwise.indexOf(facing) + turn) % 4]!]
  return against(behind, 3)
}

/** A panel of this thickness on one side of the block, over its whole height. */
function against(side: string | undefined, thickness: number): Shape[number] {
  return facingBox(side, 16 - thickness, 16)
}

/** The slice from `near` to `far`, measured along the direction from the opposite side of the block. */
function facingBox(facing: string | undefined, near: number, far: number): Shape[number] {
  const from: Rgb = [0, 0, 0]
  const to: Rgb = [16, 16, 16]
  const axis = facing === "east" || facing === "west" ? 0 : facing === "up" || facing === "down" ? 1 : 2
  const forward = facing === "east" || facing === "up" || facing === "south"
  from[axis] = forward ? near : 16 - far
  to[axis] = forward ? far : 16 - near
  return [from, to]
}

function rod(facing: string | undefined): Shape[number] {
  const [from, to] = facingBox(facing, 0, 12)
  return [from.map((value, axis) => (to[axis]! - value === 16 ? 6 : value)) as Rgb, to.map((value, axis) => (value - from[axis]! === 16 ? 10 : value)) as Rgb]
}

function colorOf(name: string): Rgb {
  const known = COLORS.find(([pattern]) => pattern.test(name))?.[1]
  if (known !== undefined) return [(known >> 16) / 255, ((known >> 8) & 255) / 255, (known & 255) / 255]
  const hash = [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7)
  return [0, 2, 4].map((shift) => 0.45 + 0.3 * (((hash >> (shift * 4)) & 15) / 15)) as Rgb
}

function tinted(color: Rgb, { lit, powered, power }: Record<string, string>): Rgb {
  if (lit === "true") return mix(color, GLOW, 0.85)
  if (power !== undefined) return mix(mix(color, [0.38, 0.13, 0.12], 0.6), POWER, Number(power) / 15)
  if (powered === "true") return mix(color, POWER, 0.6)
  return color
}

function mix(a: Rgb, b: Rgb, share: number): Rgb {
  return a.map((value, index) => value + (b[index]! - value) * share) as Rgb
}

const scaled = (point: Rgb): Rgb => point.map((value) => value / 16) as Rgb
