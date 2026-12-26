import type { BlockState } from "../../../src/protocol.ts"
import { parseBlock } from "../block.ts"
import type { Client } from "../client.ts"
import { type Atlas, plainAtlas } from "./atlas.ts"
import { boxFaces, type Faces, type Hidden } from "./faces.ts"
import { MobTextures } from "./mob-textures.ts"
import { pack, type Packed } from "./packed.ts"
import type { BlockFaces, Resources } from "./resources.ts"
import { simpleShape } from "./shapes.ts"
import { SIDES } from "./sides.ts"

const JOINS_ITSELF = /(glass|(^|_)ice|water|lava|slime_block|honey_block)$/
const NONE = new Float32Array()
const INVISIBLE = /^(cave_air|void_air)$/

/** How each block looks, with real textures or with coloured shapes. */
export class Looks {
  readonly atlas: Atlas
  /** Without them, mobs are boxes. */
  mobs: { modelOf: Client["modelOf"]; textures: MobTextures } | undefined
  private readonly resources: Resources | undefined
  private readonly known = new Map<BlockState, Look>()
  private readonly items = new Map<string, Faces | undefined>()

  constructor(resources?: Resources) {
    this.resources = resources
    this.atlas = resources?.atlas ?? plainAtlas()
  }

  /** The client may come later than the blocks. Give the same looks to the scene again, which then keeps its blocks. */
  join({ modelOf, texture }: Client) {
    this.mobs = { modelOf, textures: new MobTextures(this.atlas, texture) }
  }

  of(state: BlockState): Look {
    let look = this.known.get(state)
    if (!look) {
      const { name } = parseBlock(state)
      look = new Look(this.isFull(state), JOINS_ITSELF.test(name) ? name : undefined, (hidden) => this.resources?.faces(state, hidden) ?? this.simple(state, hidden))
      this.known.set(state, look)
    }
    return look
  }

  item(name: string): Faces | undefined {
    if (!this.items.has(name)) this.items.set(name, this.resources?.item(name))
    return this.items.get(name)
  }

  private isFull(state: BlockState): boolean {
    if (this.resources) return this.resources.isSolid(state)
    const { boxes, transparent } = simpleShape(parseBlock(state))
    return !transparent && boxes.some(({ from, to }) => from.every((value) => value === 0) && to.every((value) => value === 1))
  }

  private simple(state: BlockState, hidden: Hidden): BlockFaces {
    if (INVISIBLE.test(parseBlock(state).name)) return { solid: NONE, seeThrough: NONE }
    return { solid: boxFaces(simpleShape(parseBlock(state)).boxes, this.atlas.tile, hidden), seeThrough: NONE }
  }
}

export type PackedFaces = Record<keyof BlockFaces, Packed>

export class Look {
  readonly isFull: boolean
  /** Two neighbours with the same name here hide their sides from each other. */
  readonly joins: string | undefined
  private readonly make: (hidden: Hidden) => BlockFaces
  private readonly known: PackedFaces[] = []

  constructor(isFull: boolean, joins: string | undefined, make: (hidden: Hidden) => BlockFaces) {
    this.isFull = isFull
    this.joins = joins
    this.make = make
  }

  /** Without the sides that neighbours hide, one bit for each of `SIDES`. */
  faces(hidden: number): PackedFaces {
    let faces = this.known[hidden]
    if (!faces) {
      const { solid, seeThrough } = this.make(Object.fromEntries(SIDES.map(({ side }, bit) => [side, (hidden & (1 << bit)) !== 0])))
      faces = { solid: pack(solid, true), seeThrough: pack(seeThrough, false) }
      this.known[hidden] = faces
    }
    return faces
  }
}
