import type { Pos } from "../../../src/protocol.ts"
import { parseBlock } from "../model/block.ts"
import type { Bounds } from "../scene/camera.ts"
import { boxFaces, type Hidden, type Rgb } from "../scene/faces.ts"
import type { Looks } from "../scene/looks.ts"
import type { Placed } from "../scene/renderer.ts"
import type { BlockFaces } from "../scene/resources.ts"
import { simpleShape } from "../scene/shapes.ts"
import { indexOf, type Volume } from "./model.ts"

const SECTION = 16
const AIR = /^(air|cave_air|void_air)$/
/** Of the layers that are not made of blocks. */
const STANDS_FOR: Record<string, string> = { solid: "stone", carved: "smooth_quartz", water: "water[level=0]", lava: "lava[level=0]" }
const ALL_HIDDEN = 63

export const blockOf = (name: string): string => STANDS_FOR[name] ?? name
export const isAir = (name: string): boolean => AIR.test(name)

/** What is asked for thousands of blocks, once for each name. */
export class Palette {
  readonly names: readonly string[]
  readonly looks: Looks
  readonly air: Uint8Array
  private readonly opaque: Uint8Array
  /** Blocks of the same kind that hide the sides between them, such as water. */
  private readonly joined: Uint16Array
  private readonly faces = new Map<number, BlockFaces>()

  constructor(names: readonly string[], looks: Looks) {
    this.names = names
    this.looks = looks
    const blocks = names.map(blockOf)
    const kinds = new Map<string, number>()
    this.air = Uint8Array.from(names, (name) => Number(isAir(name)))
    this.opaque = Uint8Array.from(blocks, (block, index) => Number(!this.air[index] && looks.hides(block, "air")))
    this.joined = Uint16Array.from(blocks, (block, index) => {
      if (this.air[index] || this.opaque[index] || !looks.hides(block, block)) return 0
      const { name } = parseBlock(block)
      if (!kinds.has(name)) kinds.set(name, kinds.size + 1)
      return kinds.get(name)!
    })
  }

  hides(name: number, behind: number): boolean {
    return this.opaque[name] === 1 || (this.joined[name] !== 0 && this.joined[name] === this.joined[behind])
  }

  /** `paint` replaces the look of the block with a colour. */
  look(name: number, hidden: number, paint: { id: number; color: Rgb } | undefined): BlockFaces {
    const key = ((paint?.id ?? 0) * this.names.length + name) * (ALL_HIDDEN + 1) + hidden
    let faces = this.faces.get(key)
    if (!faces) {
      const block = blockOf(this.names[name]!)
      const sides: Hidden = { up: bit(hidden, 0), down: bit(hidden, 1), north: bit(hidden, 2), south: bit(hidden, 3), west: bit(hidden, 4), east: bit(hidden, 5) }
      faces = paint
        ? { solid: boxFaces(simpleShape(parseBlock(block)).boxes.map((box) => ({ ...box, color: paint.color })), this.looks.atlas.tile, sides), seeThrough: new Float32Array() }
        : this.looks.faces(block, sides)
      this.faces.set(key, faces)
    }
    return faces
  }
}

const bit = (bits: number, index: number): boolean => ((bits >> index) & 1) === 1

export interface Picture {
  volume: Volume
  side: 0 | 1
  bounds: Bounds
  hollow: boolean
  /** Only where the sides differ. What is missing on the shown side comes from the other one. */
  onlyDifferent: boolean
  /** Colours for the values of another volume, on the blocks of this one. */
  paint?: { volume: Volume; side: 0 | 1; colors: ReadonlyMap<number, Rgb> }
}

export interface Section {
  id: string
  solid: Placed[]
  seeThrough: Placed[]
}

/** The visible faces, one section after another so that the page can rest in between. */
export function* sectionsOf({ volume, side, bounds: { min, max }, hollow, onlyDifferent, paint }: Picture, palette: Palette): Generator<Section> {
  const { sides, size: [, height, depth] } = volume
  const [shown, other] = [sides[side], sides[1 - side]!]
  const at = onlyDifferent
    ? (index: number) => (shown[index] === other[index] ? -1 : palette.air[shown[index]!] ? other[index]! : shown[index]!)
    : (index: number) => shown[index]!
  const steps = [1, -1, -height, height, -height * depth, height * depth] as const
  const [low, high] = [min, max].map((corner, end) => corner.map((value) => Math.floor((value - end) / SECTION))) as [Pos, Pos]

  for (let sectionY = high[1]; sectionY >= low[1]; sectionY--) {
    for (let sectionX = low[0]; sectionX <= high[0]; sectionX++) {
      for (let sectionZ = low[2]; sectionZ <= high[2]; sectionZ++) {
        const section: Section = { id: `${sectionX} ${sectionY} ${sectionZ}`, solid: [], seeThrough: [] }
        const start = [sectionX, sectionY, sectionZ].map((value, axis) => Math.max(min[axis]!, value * SECTION)) as Pos
        const end = [sectionX, sectionY, sectionZ].map((value, axis) => Math.min(max[axis]!, (value + 1) * SECTION)) as Pos
        for (let x = start[0]; x < end[0]; x++) {
          for (let z = start[2]; z < end[2]; z++) {
            let index = indexOf(volume, x, start[1], z)
            for (let y = start[1]; y < end[1]; y++, index++) {
              const name = at(index)
              if (name < 0 || palette.air[name]) continue
              const isEdge = [y + 1 >= max[1], y <= min[1], z <= min[2], z + 1 >= max[2], x <= min[0], x + 1 >= max[0]]
              let hidden = 0
              for (let way = 0; way < 6; way++) {
                if (isEdge[way]) {
                  if (hollow) hidden |= 1 << way
                  continue
                }
                const neighbour = at(index + steps[way]!)
                if (neighbour >= 0 && palette.hides(neighbour, name)) hidden |= 1 << way
              }
              if (hidden === ALL_HIDDEN) continue
              const value = paint && paint.volume.sides[paint.side][indexOf(paint.volume, x, y, z)]
              const color = value === undefined ? undefined : paint!.colors.get(value)
              const { solid, seeThrough } = palette.look(name, hidden, color && { id: value! + 1, color })
              if (solid.length > 0) section.solid.push({ faces: solid, x, y, z })
              if (seeThrough.length > 0) section.seeThrough.push({ faces: seeThrough, x, y, z })
            }
          }
        }
        yield section
      }
    }
  }
}
