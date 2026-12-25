import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname } from "node:path"
import type { RunFile } from "../protocol.ts"
import { Failure } from "../failure.ts"
import type { Script } from "../live/script.ts"

/** What the engine that is right did in earlier searches, one run per line, so that it need not play again. */
export class Known {
  readonly #path: string
  readonly #runs = new Map<string, RunFile>()

  constructor(path: string, engine: string) {
    this.#path = path
    if (!existsSync(path)) {
      mkdirSync(dirname(path), { recursive: true })
      appendFileSync(path, `${JSON.stringify({ engine })}\n`)
    }
    const [header, ...lines] = readFileSync(path, "utf8").split("\n")
    const from = parse(header!)?.engine
    if (from !== engine) throw new Failure("error", `${path} is not a list of what ${engine} did`)
    // The last line has no end when an earlier search was killed while it wrote.
    const isCut = lines.pop() !== ""
    for (const line of lines) {
      const entry = parse(line)
      if (entry) this.#runs.set(entry.key, entry.run)
    }
    if (isCut) appendFileSync(path, "\n")
  }

  get size(): number {
    return this.#runs.size
  }

  get(script: Script): RunFile | undefined {
    return this.#runs.get(keyOf(script))
  }

  add(script: Script, run: RunFile): void {
    const key = keyOf(script)
    if (this.#runs.has(key)) return
    this.#runs.set(key, run)
    appendFileSync(this.#path, `${JSON.stringify({ key, run })}\n`)
  }
}

const keyOf = (script: Script): string => createHash("sha256").update(JSON.stringify(script)).digest("base64url")

function parse(line: string): any {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}
