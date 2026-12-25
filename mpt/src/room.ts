import type { Pos } from "./protocol.ts"
import { formatPos, subtract } from "./blocks.ts"
import type { Engine } from "./engines.ts"
import { Failure } from "./failure.ts"

/** Beside and below the joining position: the player does not stand in the scene and still reaches it. */
export const ORIGIN: Pos = [1, 64, 1]

/** For one file, and for all files and `place` calls of a scene together. */
export const MOST_BLOCKS = 100_000

/** What a test may ask for. Without it, a scene has the usual room. */
export type RoomName = "large"

interface Room {
  /** World coordinates. */
  from: Pos
  to: Pos
  why: string
}

/** The largest square of chunks around the joining position that is within a view distance: a circle with a border of two chunks. */
function seenWith(viewDistance: number): Room {
  let chunks = 2
  while (2 * (chunks - 1) ** 2 < viewDistance ** 2) chunks++
  return { from: [-16 * chunks, -64, -16 * chunks], to: [16 * chunks + 15, 319, 16 * chunks + 15], why: "the player sees no further" }
}

/** What Mojang's client says before its settings are known, and so does the test player. */
const USUAL_VIEW_DISTANCE = 2
const LARGE_VIEW_DISTANCE = 12

const USUAL = seenWith(USUAL_VIEW_DISTANCE)
const LARGE = seenWith(LARGE_VIEW_DISTANCE)

/** What `outside/driver.ts` empties before each test. */
const EMPTIED: Room = { from: [-32, 50, -32], to: [31, 81, 31], why: "commands empty no more than that before each test" }

const isIn = ({ from, to }: Room, pos: Pos): boolean => pos.every((value, axis) => value + ORIGIN[axis]! >= from[axis]! && value + ORIGIN[axis]! <= to[axis]!)

const extent = ({ from, to }: Room): string => `from ${formatPos(subtract(from, ORIGIN))} to ${formatPos(subtract(to, ORIGIN))}`

/** Without an engine, the room that every engine with a driver has. */
export function requireRoom(positions: Pos[], name?: RoomName, engine?: Pick<Engine, "name" | "withoutDriver">): void {
  const room = engine?.withoutDriver ? EMPTIED : name === "large" ? LARGE : USUAL
  const far = positions.find((pos) => !isIn(room, pos))
  if (!far) return
  const more = room === USUAL && isIn(LARGE, far) ? `. A test with { room: "large" } has room ${extent(LARGE)}` : ""
  const text = `the scene is too large: it has a block at ${formatPos(far)}, and ${engine ? `on ${engine.name} ` : ""}a scene goes ${extent(room)}, because ${room.why}. The player starts at -0.5 2 -0.5 and reaches about 4 blocks from where they are${more}`
  throw new Failure(engine?.withoutDriver ? "unsupported" : "setup-failed", text)
}

/** The smallest room with all these positions, if there is one. */
export const roomFor = (positions: Pos[]): RoomName | undefined => (positions.every((pos) => isIn(USUAL, pos)) ? undefined : "large")

/** How far, in chunks, the server and its players have to see. The usual distance is not named, so that nothing changes for it. */
export function viewDistanceFor(name: RoomName | undefined, engine: Pick<Engine, "name" | "withoutDriver">): number | undefined {
  if (name === undefined) return undefined
  if (name !== "large") throw new Failure("error", `room: ${JSON.stringify(name)} is unknown, it can only be "large"`)
  if (engine.withoutDriver) {
    throw new Failure("unsupported", `the test asks for a large room, and on ${engine.name} a scene goes ${extent(EMPTIED)}, because ${EMPTIED.why}`)
  }
  return LARGE_VIEW_DISTANCE
}

export function requireFewBlocks(total: number): void {
  if (total <= MOST_BLOCKS) return
  throw new Failure("setup-failed", `the scene is too large: it would have ${total} blocks, and everything in it together may have at most ${MOST_BLOCKS}`)
}
