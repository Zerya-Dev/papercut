import type { BlockState } from "../../../src/protocol.ts"
import { parseBlock } from "../model/block.ts"
import { type Atlas, plainAtlas } from "./atlas.ts"
import { boxFaces, type Hidden } from "./faces.ts"
import type { BlockFaces, Resources } from "./resources.ts"
import { simpleShape } from "./shapes.ts"

const JOINS_ITSELF = /(glass|(^|_)ice|water|lava|slime_block|honey_block)$/
const NONE = new Float32Array()
const INVISIBLE = /^(cave_air|void_air)$/

/** How each block looks, with real textures or with coloured shapes. */
export class Looks {
  readonly atlas: Atlas
  private readonly resources: Resources | undefined
  private readonly known = new Map<string, BlockFaces>()

  constructor(resources?: Resources) {
    this.resources = resources
    this.atlas = resources?.atlas ?? plainAtlas()
  }

  faces(state: BlockState, hidden: Hidden): BlockFaces {
    const id = `${state} ${Object.values(hidden).map(Number).join("")}`
    let faces = this.known.get(id)
    if (!faces) {
      faces = this.resources?.faces(state, hidden) ?? this.simple(state, hidden)
      this.known.set(id, faces)
    }
    return faces
  }

  /** Whether `state` hides the side of `behind` that touches it. */
  hides(state: BlockState, behind: BlockState): boolean {
    const { name } = parseBlock(state)
    if (name === parseBlock(behind).name && JOINS_ITSELF.test(name)) return true
    if (this.resources) return this.resources.isSolid(state)
    const { boxes, transparent } = simpleShape(parseBlock(state))
    return !transparent && boxes.some(({ from, to }) => from.every((value) => value === 0) && to.every((value) => value === 1))
  }

  private simple(state: BlockState, hidden: Hidden): BlockFaces {
    if (INVISIBLE.test(parseBlock(state).name)) return { solid: NONE, seeThrough: NONE }
    return { solid: boxFaces(simpleShape(parseBlock(state)).boxes, this.atlas.tile, hidden), seeThrough: NONE }
  }
}
