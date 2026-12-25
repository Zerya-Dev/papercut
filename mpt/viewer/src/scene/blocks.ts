import type { BlockState, Face, Pos } from "../../../src/protocol.ts"
import { AIR, posOf, stateAt, type Timeline } from "../model/world.ts"
import type { Looks, Look } from "./looks.ts"
import type { place } from "./faces.ts"

export const SECTION = 16
/** One more block on each side, because neighbours hide faces. */
const PADDED = SECTION + 2

/** The bit of a side is its place here. */
export const SIDES: readonly { side: Face; offset: Pos }[] = [
  { side: "up", offset: [0, 1, 0] },
  { side: "down", offset: [0, -1, 0] },
  { side: "north", offset: [0, 0, -1] },
  { side: "south", offset: [0, 0, 1] },
  { side: "west", offset: [-1, 0, 0] },
  { side: "east", offset: [1, 0, 0] },
]

/** For the highest section of the game's worlds and those that are farthest away. More would not fit into a number. */
const [HIGH, FAR] = [2 ** 8, 2 ** 21]
/** Numbers, because joined strings are slow when there are many. */
export const nameOf = (x: number, y: number, z: number): number => ((x + FAR) * 2 * HIGH + y + HIGH) * 2 * FAR + z + FAR
const indexOf = (x: number, y: number, z: number): number => (y * SECTION + z) * SECTION + x
const paddedIndexOf = (x: number, y: number, z: number): number => ((y + 1) * PADDED + z + 1) * PADDED + x + 1
const STEPS = SIDES.map(({ offset: [x, y, z] }) => paddedIndexOf(x, y, z) - paddedIndexOf(0, 0, 0))

export interface Section {
  /** Counts sections, not blocks. */
  pos: Pos
  ids: Uint16Array
}

export class Blocks {
  /** By number. Air is 0. */
  readonly states: BlockState[] = [AIR]
  readonly sections = new Map<number, Section>()
  private changed = new Set<number>()
  private readonly ids = new Map<BlockState, number>([[AIR, 0]])
  private shown: { timeline: Timeline; tick: number } | undefined

  show(timeline: Timeline, tick: number) {
    const before = this.shown
    this.shown = { timeline, tick }
    if (before?.timeline !== timeline) {
      for (const key of timeline.history.keys()) this.set(posOf(key), stateAt(timeline, key, tick))
      for (const key of before?.timeline.history.keys() ?? []) if (!timeline.history.has(key)) this.set(posOf(key), AIR)
      return
    }
    const [from, to] = [Math.min(before.tick, tick), Math.max(before.tick, tick)]
    const between = timeline.changeTicks.filter((each) => each > from && each <= to)
    const keys = new Set(between.flatMap((each) => timeline.changes.get(each)!.map(({ key }) => key)))
    for (const key of keys) this.set(posOf(key), stateAt(timeline, key, tick))
  }

  takeChanged(): Set<number> {
    const { changed } = this
    this.changed = new Set()
    return changed
  }

  around({ pos: [sx, sy, sz], ids }: Section, into: Uint16Array) {
    into.fill(0)
    for (let y = 0; y < SECTION; y++) {
      for (let z = 0; z < SECTION; z++) {
        const from = indexOf(0, y, z)
        into.set(ids.subarray(from, from + SECTION), paddedIndexOf(0, y, z))
      }
    }
    const last = SECTION - 1
    const [up, down, north, south, west, east] = SIDES.map(({ offset: [x, y, z] }) => this.sections.get(nameOf(sx + x, sy + y, sz + z))?.ids)
    for (let a = 0; a < SECTION; a++) {
      for (let b = 0; b < SECTION; b++) {
        if (up) into[paddedIndexOf(a, SECTION, b)] = up[indexOf(a, 0, b)]!
        if (down) into[paddedIndexOf(a, -1, b)] = down[indexOf(a, last, b)]!
        if (north) into[paddedIndexOf(a, b, -1)] = north[indexOf(a, b, last)]!
        if (south) into[paddedIndexOf(a, b, SECTION)] = south[indexOf(a, b, 0)]!
        if (west) into[paddedIndexOf(-1, a, b)] = west[indexOf(last, a, b)]!
        if (east) into[paddedIndexOf(SECTION, a, b)] = east[indexOf(0, a, b)]!
      }
    }
  }

  private set([x, y, z]: Pos, state: BlockState) {
    const [sx, sy, sz] = [x, y, z].map((value) => Math.floor(value / SECTION)) as Pos
    const name = nameOf(sx, sy, sz)
    let section = this.sections.get(name)
    if (!section) {
      if (state === AIR) return
      section = { pos: [sx, sy, sz], ids: new Uint16Array(SECTION ** 3) }
      this.sections.set(name, section)
    }
    const [lx, ly, lz] = [x - sx * SECTION, y - sy * SECTION, z - sz * SECTION]
    const [index, id] = [indexOf(lx, ly, lz), this.idOf(state)]
    if (section.ids[index] === id) return
    section.ids[index] = id
    this.changed.add(name)
    const last = SECTION - 1
    if (lx === 0 || lx === last) this.touch(sx + (lx === 0 ? -1 : 1), sy, sz)
    if (ly === 0 || ly === last) this.touch(sx, sy + (ly === 0 ? -1 : 1), sz)
    if (lz === 0 || lz === last) this.touch(sx, sy, sz + (lz === 0 ? -1 : 1))
  }

  private touch(x: number, y: number, z: number) {
    const name = nameOf(x, y, z)
    if (this.sections.has(name)) this.changed.add(name)
  }

  private idOf(state: BlockState): number {
    let id = this.ids.get(state)
    if (id === undefined) {
      id = this.states.length
      this.states.push(state)
      this.ids.set(state, id)
    }
    return id
  }
}

type Placed = Parameters<typeof place>[0][number]

/** Finds the faces that the blocks of a section show. */
export class Mesher {
  private readonly looks: Looks
  private readonly known: Look[] = []
  private readonly near = new Uint16Array(PADDED ** 3)

  constructor(looks: Looks) {
    this.looks = looks
  }

  facesOf(blocks: Blocks, section: Section): { solid: Placed[]; seeThrough: Placed[] } {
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
          if (faces.solid.length > 0) solid.push({ faces: faces.solid, x: ox + x, y: oy + y, z: oz + z })
          if (faces.seeThrough.length > 0) seeThrough.push({ faces: faces.seeThrough, x: ox + x, y: oy + y, z: oz + z })
        }
      }
    }
    return { solid, seeThrough }
  }
}
