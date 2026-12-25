import type { Pos } from "../protocol.ts"
import { Failure } from "../failure.ts"
import { MOST_BLOCKS } from "../room.ts"

export const MOST_BYTES = 32 * 1024 * 1024
/** More than the whole area that a player sees, and few enough to go through in a second. */
const MOST_POSITIONS = 16_777_216
/** As far as a Minecraft world goes. */
export const FARTHEST = 30_000_000

export const broken = (what: string): Failure => new Failure("setup-failed", `the file is broken: ${what}`)

export const formatSize = (size: Pos): string => size.join(" x ")

/** Text from the file, safe to print. */
export function printable(text: string): string {
  if (/^[\w:./ -]{1,64}$/.test(text)) return text
  const escaped = JSON.stringify(text.slice(0, 64)).replace(/[^\x20-\x7e]/g, (letter) => `\\u${letter.charCodeAt(0).toString(16).padStart(4, "0")}`)
  return text.length > 64 ? `${escaped}...` : escaped
}

/** Counts what one file asks for, all its regions together, and stops before it takes the memory. */
export class Budget {
  #positions = 0
  #blocks = 0

  /** The number of positions in a box. */
  box(size: Pos): number {
    const [x, y, z] = size
    if (x < 1 || y < 1 || z < 1) throw broken(`it has a box of ${formatSize(size)}`)
    this.#positions += x * y * z
    if (this.#positions > MOST_POSITIONS) {
      throw new Failure("setup-failed", `the box of ${formatSize(size)} is too large: a file may cover at most ${MOST_POSITIONS} positions`)
    }
    return x * y * z
  }

  block(): void {
    if (++this.#blocks > MOST_BLOCKS) throw new Failure("setup-failed", `it has more than ${MOST_BLOCKS} blocks, and a scene takes no more`)
  }
}
