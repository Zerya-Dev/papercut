import type { Pos } from "../../../src/protocol.ts"
import type { Bounds } from "./camera.ts"

/** The first position on the ray for which `found` is true, going from block to block inside the bounds. */
export function pick(from: ArrayLike<number>, direction: ArrayLike<number>, { min, max }: Bounds, found: (pos: Pos) => boolean): Pos | undefined {
  const axes = [0, 1, 2] as const
  let enter = 0
  let leave = Infinity
  for (const axis of axes) {
    const near = (min[axis] - from[axis]!) / direction[axis]!
    const far = (max[axis] - from[axis]!) / direction[axis]!
    enter = Math.max(enter, Math.min(near, far))
    leave = Math.min(leave, Math.max(near, far))
  }
  if (!(enter < leave)) return undefined

  const start = axes.map((axis) => from[axis]! + direction[axis]! * enter)
  const cell = axes.map((axis) => Math.min(max[axis] - 1, Math.max(min[axis], Math.floor(start[axis]!)))) as Pos
  const next = axes.map((axis) => ((direction[axis]! > 0 ? cell[axis] + 1 : cell[axis]) - from[axis]!) / direction[axis]!)
  for (;;) {
    if (found(cell)) return cell
    const axis = axes.reduce((best, other) => (next[other]! < next[best]! ? other : best))
    const step = direction[axis]! > 0 ? 1 : -1
    cell[axis] += step
    if (cell[axis] < min[axis] || cell[axis] >= max[axis]) return undefined
    next[axis]! += Math.abs(1 / direction[axis]!)
  }
}
