export interface Spot {
  text: string
  /** In pixels. */
  x: number
  y: number
}

const LETTER = 7
const LINE = 13
const GAP = 4
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
/** Nobody can read more of them, and each one costs time while the scene turns. */
const MOST = 80

export function touch(a: Spot, b: Spot): boolean {
  return Math.abs(a.x - b.x) < ((a.text.length + b.text.length) * LETTER) / 2 + GAP && Math.abs(a.y - b.y) < LINE
}

/** The numbers from `from` to below `to` that have room, in even steps and apart from what already stands there. */
export function numbersWithRoom(from: number, to: number, spotOf: (value: number) => Spot | undefined, taken: readonly Spot[]): Spot[] {
  const base = [1, 10, 100, 1000].find((step) => (to - from) / step <= MOST) ?? 10_000
  const spots = new Map<number, Spot>()
  for (let value = Math.ceil(from / base) * base; value < to; value += base) {
    const spot = spotOf(value)
    if (spot) spots.set(value, spot)
  }
  const every = (step: number) => [...spots].filter(([value]) => value % step === 0).map(([, spot]) => spot)
  const step = STEPS.filter((step) => step >= base).find((step) => every(step).every((spot, index, all) => index === 0 || !touch(all[index - 1]!, spot)))
  return step === undefined ? [] : every(step).filter((spot) => !taken.some((other) => touch(other, spot)))
}
