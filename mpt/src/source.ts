import type { Source } from "./protocol.ts"

/** Remembers where a call came from. Reading it is the slow part, so that waits until somebody needs it. */
export class Call {
  readonly #error = new Error()

  /** The nearest line inside this file, also when a helper in another file made the call. */
  sourceIn(file: string): Source | undefined {
    for (const line of (this.#error.stack ?? "").split("\n")) {
      const at = line.indexOf(`${file}:`)
      const place = at < 0 ? undefined : /^:(\d+):(\d+)/.exec(line.slice(at + file.length))
      if (place) return { file, line: Number(place[1]), column: Number(place[2]) }
    }
    return undefined
  }
}
