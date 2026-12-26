// Where a worker of `WarmPool` begins. Vitest takes a while to load, and test players take longer, so they start first.
import { flushCompileCache } from "node:module"
import type { StartedEarly } from "../session.ts"
import { Supervised } from "../process.ts"

export interface EarlyPlayer {
  engine: string
  command: string[]
  cwd: string
}

process.on("disconnect", () => process.exit(1))

const early = process.env.MPT_EARLY_PLAYER
if (early) {
  const { engine, command, cwd } = JSON.parse(early) as EarlyPlayer
  delete process.env.MPT_EARLY_PLAYER
  ;(globalThis as StartedEarly).mptEarly = { engine, process: new Supervised({ command, cwd }) }
}

await import("./worker.ts")
// Node does it at the end of a process, but this one is killed.
flushCompileCache()
