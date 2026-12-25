import type { Pos } from "../../../src/protocol.ts"
import { parseBlock } from "../model/block.ts"
import type { Bounds } from "../scene/camera.ts"
import { nameOf, SECTION } from "../scene/blocks.ts"
import { boxFaces, type Rgb } from "../scene/faces.ts"
import type { Look, Looks, PackedFaces } from "../scene/looks.ts"
import type { PlacedSection } from "../scene/mesh.ts"
import { pack } from "../scene/packed.ts"
import { simpleShape } from "../scene/shapes.ts"
import { SIDES } from "../scene/sides.ts"
import { indexOf, type Volume } from "./model.ts"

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
  private readonly blocks: readonly Look[]
  private readonly painted = new Map<string, PackedFaces>()

  constructor(names: readonly string[], looks: Looks) {
    this.names = names
    this.looks = looks
    this.air = Uint8Array.from(names, (name) => Number(isAir(name)))
    this.blocks = names.map((name) => looks.of(blockOf(name)))
  }

  hides(name: number, behind: number): boolean {
    if (this.air[name]) return false
    const { isFull, joins } = this.blocks[name]!
    return isFull || (joins !== undefined && joins === this.blocks[behind]!.joins)
  }

  /** `paint` replaces the look of the block with a colour. */
  look(name: number, hidden: number, paint: { id: number; color: Rgb } | undefined): PackedFaces {
    if (!paint) return this.blocks[name]!.faces(hidden)
    const key = `${paint.id} ${name} ${hidden}`
    let faces = this.painted.get(key)
    if (!faces) {
      const boxes = simpleShape(parseBlock(blockOf(this.names[name]!))).boxes.map((box) => ({ ...box, color: paint.color }))
      const sides = Object.fromEntries(SIDES.map(({ side }, bit) => [side, ((hidden >> bit) & 1) === 1]))
      faces = { solid: pack(boxFaces(boxes, this.looks.atlas.tile, sides), true), seeThrough: pack(new Float32Array(), false) }
      this.painted.set(key, faces)
    }
    return faces
  }
}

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

/** The visible faces, one section after another so that the page can rest in between. */
export function* sectionsOf({ volume, side, bounds: { min, max }, hollow, onlyDifferent, paint }: Picture, palette: Palette): Generator<PlacedSection> {
  const { sides, size: [, height, depth] } = volume
  const [shown, other] = [sides[side], sides[1 - side]!]
  const at = onlyDifferent
    ? (index: number) => (shown[index] === other[index] ? -1 : palette.air[shown[index]!] ? other[index]! : shown[index]!)
    : (index: number) => shown[index]!
  const steps = SIDES.map(({ axis, way }) => [height * depth, 1, height][axis]! * way)
  const [low, high] = [min, max].map((corner, end) => corner.map((value) => Math.floor((value - end) / SECTION))) as [Pos, Pos]

  for (let sectionY = high[1]; sectionY >= low[1]; sectionY--) {
    for (let sectionX = low[0]; sectionX <= high[0]; sectionX++) {
      for (let sectionZ = low[2]; sectionZ <= high[2]; sectionZ++) {
        const section: PlacedSection = { name: nameOf(sectionX, sectionY, sectionZ), pos: [sectionX, sectionY, sectionZ], solid: [], seeThrough: [] }
        const start = [sectionX, sectionY, sectionZ].map((value, axis) => Math.max(min[axis]!, value * SECTION)) as Pos
        const end = [sectionX, sectionY, sectionZ].map((value, axis) => Math.min(max[axis]!, (value + 1) * SECTION)) as Pos
        for (let x = start[0]; x < end[0]; x++) {
          for (let z = start[2]; z < end[2]; z++) {
            let index = indexOf(volume, x, start[1], z)
            for (let y = start[1]; y < end[1]; y++, index++) {
              const name = at(index)
              if (name < 0 || palette.air[name]) continue
              const pos: Pos = [x, y, z]
              let hidden = 0
              for (let side = 0; side < SIDES.length; side++) {
                const { axis, way } = SIDES[side]!
                if (way > 0 ? pos[axis] + 1 >= max[axis] : pos[axis] <= min[axis]) {
                  if (hollow) hidden |= 1 << side
                  continue
                }
                const neighbour = at(index + steps[side]!)
                if (neighbour >= 0 && palette.hides(neighbour, name)) hidden |= 1 << side
              }
              if (hidden === ALL_HIDDEN) continue
              const value = paint && paint.volume.sides[paint.side][indexOf(paint.volume, x, y, z)]
              const color = value === undefined ? undefined : paint!.colors.get(value)
              const { solid, seeThrough } = palette.look(name, hidden, color && { id: value! + 1, color })
              if (solid.words.length > 0) section.solid.push({ mesh: solid, pos })
              if (seeThrough.words.length > 0) section.seeThrough.push({ mesh: seeThrough, pos })
            }
          }
        }
        yield section
      }
    }
  }
}
