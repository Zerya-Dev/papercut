import type { Work } from "../frames.ts"
import type { Range } from "./range.ts"

const NARROWEST = 34
const GAP = 2
const MOST = 400

export interface Stage {
  tick: number
  left: number
  room: number
}

/**
 * The ticks that get a picture. Each step of the zoom takes a part of what the closer one shows, or every
 * turn of the wheel would need new pictures.
 */
export function stagesOf(changed: readonly number[], difference: number | undefined, { from, ticks }: Range, width: number, picture: number): Stage[] {
  const leftOf = (tick: number) => ((tick - from) / ticks) * width
  const every = 2 ** Math.max(0, Math.ceil(Math.log2((NARROWEST * ticks) / width)))
  const chosen: number[] = []
  let part = -1
  for (const tick of changed) {
    if (tick >= from + ticks) break
    const isNext = Math.floor(tick / every) !== part
    if (!isNext && tick !== difference) continue
    part = Math.floor(tick / every)
    const last = chosen.at(-1)
    if (last === undefined || leftOf(tick) - leftOf(last) >= NARROWEST) chosen.push(tick)
    else if (tick === difference) chosen.splice(-1, 1, tick)
  }
  return chosen.map((tick, index) => {
    const left = leftOf(tick)
    const next = index + 1 < chosen.length ? leftOf(chosen[index + 1]!) - GAP : width
    return { tick, left, room: Math.min(picture, next - left) }
  }).filter(({ left, room }) => left + room > 0)
}

/** The pictures of one run by tick. A new one looks like its neighbour until it is painted. */
export class Pictures<P> {
  private readonly all = new Map<number, { picture: P; size: number | undefined }>()
  private readonly make: (tick: number, like: P | undefined) => P
  private readonly paint: (picture: P, tick: number, size: number) => unknown

  constructor(make: (tick: number, like: P | undefined) => P, paint: (picture: P, tick: number, size: number) => unknown) {
    this.make = make
    this.paint = paint
  }

  at(tick: number): P {
    const known = this.all.get(tick)
    if (known) return known.picture
    const picture = this.make(tick, this.nearest(tick))
    this.all.set(tick, { picture, size: undefined })
    return picture
  }

  /** The work for those of these ticks that have no picture of this size. */
  missing(ticks: readonly number[], size: number): Work[] {
    this.dropBesides(new Set(ticks))
    return ticks.filter((tick) => this.all.get(tick)?.size !== size).map((tick) => () => {
      const { picture } = this.all.get(tick)!
      if (this.paint(picture, tick, size) === false) return false
      this.all.set(tick, { picture, size })
      return true
    })
  }

  /** All have to be painted again, and stay in sight until then. */
  outdate() {
    for (const each of this.all.values()) each.size = undefined
  }

  private nearest(tick: number): P | undefined {
    let found: { tick: number; picture: P } | undefined
    for (const [other, { picture, size }] of this.all) {
      if (size !== undefined && (!found || Math.abs(other - tick) < Math.abs(found.tick - tick))) found = { tick: other, picture }
    }
    return found?.picture
  }

  private dropBesides(needed: ReadonlySet<number>) {
    for (const tick of this.all.keys()) {
      if (this.all.size <= MOST) return
      if (!needed.has(tick)) this.all.delete(tick)
    }
  }
}
