import type { Source } from "./protocol.ts"

/** Stacks as text by the places in them. A loop makes thousands of calls from one place, and mapping it to its source is slow. */
const texts = new Map<string, string>()

/** After an edit the same place can be another line of the source. */
export const forgetPlaces = (): void => texts.clear()

function readStack(error: Error): string {
  const prepare = Error.prepareStackTrace
  Error.prepareStackTrace = (_, sites) => {
    const key = sites.map((site) => `${site.getFileName()}:${site.getLineNumber()}:${site.getColumnNumber()}`).join(" ")
    let text = texts.get(key)
    if (text === undefined) {
      text = String(prepare ? prepare(error, sites) : sites.map((site) => `at ${site}`).join("\n"))
      texts.set(key, text)
    }
    return text
  }
  try {
    return error.stack ?? ""
  } finally {
    Error.prepareStackTrace = prepare
  }
}

/** Remembers where a call came from. Reading it is the slow part, so that waits until somebody needs it. */
export class Call {
  readonly #error = new Error()

  /** The nearest line inside this file, also when a helper in another file made the call. */
  sourceIn(file: string): Source | undefined {
    for (const line of readStack(this.#error).split("\n")) {
      const at = line.indexOf(`${file}:`)
      const place = at < 0 ? undefined : /^:(\d+):(\d+)/.exec(line.slice(at + file.length))
      if (place) return { file, line: Number(place[1]), column: Number(place[2]) }
    }
    return undefined
  }
}
