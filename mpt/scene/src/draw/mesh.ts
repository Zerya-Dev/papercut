import type { Pos } from "../../../src/protocol.ts"
import { type Blocks, PADDED, paddedIndexOf, SECTION, type Section } from "./blocks.ts"
import type { Bounds } from "./camera.ts"
import type { Look, Looks } from "./looks.ts"
import type { Cell } from "./order.ts"
import { GROUPS, type Packed, QUAD_WORDS, WORDS } from "./packed.ts"
import { SIDES } from "./sides.ts"

export interface Solid extends Bounds {
  words: Uint32Array
  /** The first quad of each group, and at the end the number of all quads. */
  starts: number[]
  /** For each side where its first face begins. Only an eye beyond it sees any of them. */
  planes: number[]
}

export interface SeeThrough extends Bounds {
  words: Uint32Array
  cells: Cell[]
}

export interface SectionMesh {
  solid: Solid | undefined
  seeThrough: SeeThrough | undefined
}

export interface Placed {
  mesh: Packed
  pos: Pos
}

export type PlacedFaces = Record<"solid" | "seeThrough", Placed[]>

export interface PlacedSection extends PlacedFaces {
  /** From `nameOf`. */
  name: number
  pos: Pos
}

const STEPS = SIDES.map(({ axis, way }) => [1, PADDED * PADDED, PADDED][axis]! * way)

export class Mesher {
  private readonly looks: Looks
  private readonly known: Look[] = []
  private readonly near = new Uint16Array(PADDED ** 3)

  constructor(looks: Looks) {
    this.looks = looks
  }

  facesOf(blocks: Blocks, section: Section): PlacedFaces {
    const { near, known } = this
    const lookOf = (id: number): Look => (known[id] ??= this.looks.of(blocks.states[id]!))
    const [solid, seeThrough]: [Placed[], Placed[]] = [[], []]
    const [ox, oy, oz] = section.pos.map((value) => value * SECTION) as Pos
    blocks.around(section, near)
    for (let y = 0; y < SECTION; y++) {
      for (let z = 0; z < SECTION; z++) {
        for (let x = 0, at = paddedIndexOf(0, y, z); x < SECTION; x++, at++) {
          const id = near[at]!
          if (id === 0) continue
          const look = lookOf(id)
          let hidden = 0
          for (let side = 0; side < STEPS.length; side++) {
            const other = near[at + STEPS[side]!]!
            if (other === 0) continue
            const { isFull, joins } = lookOf(other)
            if (isFull || (joins !== undefined && joins === look.joins)) hidden |= 1 << side
          }
          const faces = look.faces(hidden)
          if (faces.solid.words.length > 0) solid.push({ mesh: faces.solid, pos: [ox + x, oy + y, oz + z] })
          if (faces.seeThrough.words.length > 0) seeThrough.push({ mesh: faces.seeThrough, pos: [ox + x, oy + y, oz + z] })
        }
      }
    }
    return { solid, seeThrough }
  }
}

export const meshOf = ({ solid, seeThrough }: PlacedFaces): SectionMesh =>
  ({ solid: solid.length > 0 ? grouped(solid) : undefined, seeThrough: seeThrough.length > 0 ? inCells(seeThrough) : undefined })

function grouped(parts: readonly Placed[]): Solid {
  const starts = new Array<number>(GROUPS + 1).fill(0)
  for (const { mesh } of parts) for (let group = 0; group < GROUPS; group++) starts[group + 1]! += mesh.quads[group]!
  for (let group = 0; group < GROUPS; group++) starts[group + 1]! += starts[group]!
  const words = new Uint32Array(starts[GROUPS]! * QUAD_WORDS)
  const floats = new Float32Array(words.buffer)
  const next = starts.slice()
  for (const { mesh, pos } of parts) {
    let from = 0
    for (let group = 0; group < GROUPS; group++) {
      const quads = mesh.quads[group]!
      if (quads === 0) continue
      put(mesh, from, quads, pos, words, floats, next[group]!)
      next[group]! += quads
      from += quads
    }
  }
  const planes = SIDES.map(({ axis, way }, side) => {
    let first = Infinity
    for (let quad = starts[side + 1]!; quad < starts[side + 2]!; quad++) first = Math.min(first, floats[quad * QUAD_WORDS + axis]! * way)
    return first
  })
  return { words, starts, planes, ...around(parts) }
}

function inCells(parts: readonly Placed[]): SeeThrough {
  const words = new Uint32Array(parts.reduce((sum, { mesh }) => sum + mesh.words.length, 0))
  const floats = new Float32Array(words.buffer)
  let first = 0
  const cells = parts.map(({ mesh, pos }): Cell => {
    const quads = mesh.words.length / QUAD_WORDS
    put(mesh, 0, quads, pos, words, floats, first)
    first += quads
    return { pos, first: first - quads, quads }
  })
  return { words, cells, ...around(parts) }
}

function put(mesh: Packed, from: number, quads: number, [x, y, z]: Pos, words: Uint32Array, floats: Float32Array, to: number) {
  words.set(mesh.words.subarray(from * QUAD_WORDS, (from + quads) * QUAD_WORDS), to * QUAD_WORDS)
  for (let corner = to * QUAD_WORDS; corner < (to + quads) * QUAD_WORDS; corner += WORDS) {
    floats[corner]! += x
    floats[corner + 1]! += y
    floats[corner + 2]! += z
  }
}

function around(parts: readonly Placed[]): Bounds {
  const [min, max]: [Pos, Pos] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]
  for (const { mesh, pos } of parts) {
    for (const axis of [0, 1, 2] as const) {
      min[axis] = Math.min(min[axis], pos[axis] + mesh.min[axis])
      max[axis] = Math.max(max[axis], pos[axis] + mesh.max[axis])
    }
  }
  return { min, max }
}

/** What an eye can see of a mesh, as pairs of a first quad and an amount. */
export function rangesFrom(eye: Pos, { starts, planes }: Pick<Solid, "starts" | "planes">): number[] {
  const ranges: number[] = []
  for (let group = 0; group < GROUPS; group++) {
    const quads = starts[group + 1]! - starts[group]!
    if (quads === 0) continue
    if (group > 0 && eye[SIDES[group - 1]!.axis] * SIDES[group - 1]!.way <= planes[group - 1]!) continue
    const last = ranges.length - 1
    if (last > 0 && ranges[last - 1]! + ranges[last]! === starts[group]) ranges[last]! += quads
    else ranges.push(starts[group]!, quads)
  }
  return ranges
}
