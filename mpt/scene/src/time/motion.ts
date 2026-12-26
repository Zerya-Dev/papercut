import type { Place } from "../../../src/protocol.ts"

/** How something moves on its own, from one tick to the next. */
interface Motion {
  gravity: number
  drag: number
  /** Living things move first and are pulled down afterwards. */
  movesFirst: boolean
  /** The server tells a new place only after so many ticks, unless something happens. */
  interval: number
}

const LIVING: Motion = { gravity: 0.08, drag: 0.98, movesFirst: true, interval: 3 }
const THROWN: Motion = { gravity: 0.03, drag: 0.99, movesFirst: false, interval: 10 }
const ARROW: Motion = { gravity: 0.05, drag: 0.99, movesFirst: true, interval: 20 }
const MOTIONS: Record<string, Motion> = {
  falling_block: { gravity: 0.04, drag: 0.98, movesFirst: false, interval: 20 },
  item: { gravity: 0.04, drag: 0.98, movesFirst: false, interval: 20 },
  tnt: { gravity: 0.04, drag: 0.98, movesFirst: false, interval: 10 },
  experience_orb: { gravity: 0.03, drag: 0.98, movesFirst: false, interval: 20 },
  arrow: ARROW,
  spectral_arrow: ARROW,
  snowball: THROWN,
  egg: THROWN,
  ender_pearl: THROWN,
  player: { ...LIVING, interval: 2 },
}
/** Living things lose more of their speed to the sides than up and down. */
const LIVING_SIDES = 0.91

export const motionOf = (type: string): Motion => MOTIONS[type] ?? LIVING

/** What the recording has about one moment. */
export interface Fix {
  tick: number
  pos: Place
  velocity: Place
  ground: boolean
}

type Way = Place[]

/** Where something is in each tick after `from`, when only the floor is in its way. */
export function forward(motion: Motion, { pos, velocity }: Fix, ticks: number, floor: number): Way {
  const [at, speed]: [Place, Place] = [[...pos], [...velocity]]
  return Array.from({ length: ticks }, () => {
    if (motion.movesFirst) move(at, speed, 1)
    speed[1] -= motion.gravity
    if (!motion.movesFirst) move(at, speed, 1)
    if (at[1] <= floor) [at[1], speed[1]] = [floor, 0]
    slow(motion, speed, 1)
    return [...at] as Place
  })
}

/** Where it was in each of the `ticks` before `to`, the earliest first. */
export function backward(motion: Motion, { pos, velocity }: Fix, ticks: number, floor: number): Way {
  const [at, speed]: [Place, Place] = [[...pos], [...velocity]]
  return Array.from({ length: ticks }, () => {
    slow(motion, speed, -1)
    if (!motion.movesFirst) move(at, speed, -1)
    speed[1] += motion.gravity
    if (motion.movesFirst) move(at, speed, -1)
    return [at[0], Math.max(at[1], floor), at[2]] as Place
  }).reverse()
}

function move(at: Place, speed: Place, direction: 1 | -1) {
  for (const axis of [0, 1, 2] as const) at[axis] += speed[axis] * direction
}

function slow({ drag, movesFirst }: Motion, speed: Place, power: 1 | -1) {
  const sides = movesFirst ? LIVING_SIDES : drag
  speed[0] *= sides ** power
  speed[1] *= drag ** power
  speed[2] *= sides ** power
}

/**
 * The places between two known ones. In the air both ends are followed, and each axis changes from one to the other where
 * they meet. On the ground nobody can know, so it is a straight line in the last ticks before the new place was told.
 */
export function between(type: string, from: Fix, to: Fix, floor: number): Way {
  const motion = motionOf(type)
  const ticks = to.tick - from.tick
  if (ticks < 2) return []
  if (from.ground && to.ground) return straight(from, to, motion.interval)
  const start = [from.pos, ...forward(motion, from, ticks, floor)]
  const end = to.ground ? Array.from({ length: ticks + 1 }, () => to.pos) : [...backward(motion, to, ticks, floor), to.pos]
  const axes = [0, 1, 2].map((axis) => meet(start.map((pos) => pos[axis]!), end.map((pos) => pos[axis]!)))
  return Array.from({ length: ticks - 1 }, (_, index) => axes.map((values) => values[index + 1]!) as Place)
}

function straight(from: Fix, to: Fix, interval: number): Way {
  const ticks = to.tick - from.tick
  const moving = Math.min(ticks, interval)
  return Array.from({ length: ticks - 1 }, (_, index) => {
    const share = Math.max(0, index + 1 - (ticks - moving)) / moving
    return from.pos.map((value, axis) => value + (to.pos[axis]! - value) * share) as Place
  })
}

/** Follows `a` until it crosses `b`, or comes closest to it. A gap that is left there is spread over all ticks. */
function meet(a: number[], b: number[]): number[] {
  const last = a.length - 1
  const gaps = a.map((value, index) => b[index]! - value)
  const crossing = gaps.findIndex((gap, index) => index > 0 && gap * gaps[index - 1]! < 0)
  if (crossing > 0) return a.map((value, index) => (index < crossing ? value : b[index]!))
  let at = 0
  gaps.forEach((gap, index) => Math.abs(gap) <= Math.abs(gaps[at]!) && (at = index))
  const gap = gaps[at]!
  return a.map((value, index) => (index <= at ? value + (gap * index) / last : b[index]! - (gap * (last - index)) / last))
}
