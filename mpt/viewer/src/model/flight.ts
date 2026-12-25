import type { Pos } from "../../../src/protocol.ts"

/** Blocks in a second. Spectators in the game fly about as fast as `START_SPEED`. */
export const START_SPEED = 11
const [SLOWEST, FASTEST] = [1, 200]
const FASTER = 1.2
/** How much of the way to the wanted speed is left after a second. */
const GLIDE = 1e-5

const FORWARD: Record<string, number> = { KeyW: 1, KeyS: -1 }
const RIGHT: Record<string, number> = { KeyD: 1, KeyA: -1 }
const UP: Record<string, number> = { Space: 1, ShiftLeft: -1, ShiftRight: -1 }

/** The places on the keyboard, because letters stand elsewhere on other keyboards. */
export const FLIGHT_KEYS: ReadonlySet<string> = new Set([FORWARD, RIGHT, UP].flatMap(Object.keys))

export const nextSpeed = (speed: number, turns: number): number => Math.min(FASTEST, Math.max(SLOWEST, speed * FASTER ** turns))

/** Where the held keys lead. As in the game, looking up or down does not change the height. */
export function heading(held: ReadonlySet<string>, yaw: number): Pos {
  const sum = (keys: Record<string, number>) => Math.sign([...held].reduce((all, key) => all + (keys[key] ?? 0), 0))
  const [forward, right, up] = [sum(FORWARD), sum(RIGHT), sum(UP)]
  const length = Math.hypot(forward, right) || 1
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
  return [(right * cos - forward * sin) / length, up, (-right * sin - forward * cos) / length]
}

/** The speed after a moment, which comes near to the wanted one but does not jump to it. */
export function glide(now: Pos, wanted: Pos, seconds: number): Pos {
  const rest = GLIDE ** seconds
  const next = now.map((value, axis) => wanted[axis]! + (value - wanted[axis]!) * rest) as Pos
  return Math.hypot(...next) < 0.01 ? [0, 0, 0] : next
}
