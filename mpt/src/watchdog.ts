import { writeSync } from "node:fs"
import { url as inspectorUrl } from "node:inspector"
import { Worker } from "node:worker_threads"
import { Failure } from "./failure.ts"

export const BLOCK_LIMIT = Number(process.env.MPT_BLOCK_LIMIT ?? 10_000)

type Listener = (failure: Failure) => void

/** What the watching thread needs: a counter that moves while this thread is alive, and the limit. */
export interface Watched {
  beat: SharedArrayBuffer
  limit: number
}

class Watchdog {
  readonly listeners = new Set<Listener>()

  constructor() {
    // Somebody with a debugger stops the thread on purpose.
    if (inspectorUrl()) return
    const beat = new Int32Array(new SharedArrayBuffer(4))
    setInterval(() => Atomics.add(beat, 0, 1), BLOCK_LIMIT / 20).unref()
    const watched: Watched = { beat: beat.buffer, limit: BLOCK_LIMIT }
    const thread = new Worker(new URL("watchdog-thread.ts", import.meta.url), { workerData: watched })
    thread.on("message", (place: string) => {
      const failure = new Failure("error", `blocked for ${BLOCK_LIMIT / 1000} s without waiting for anything, stopped at ${place}`)
      if (this.listeners.size) for (const listener of this.listeners) listener(failure)
      else {
        writeSync(2, `mpt: ${failure.message}\n`)
        process.kill(process.pid, "SIGKILL")
      }
    })
    // Only now, because listening for messages keeps the process alive again.
    thread.unref()
  }
}

const shared = globalThis as { mptWatchdog?: Watchdog }

/** Interrupts code that never gives control back, such as an endless loop in a test. No timer could do that. */
export const watch = (): Watchdog => (shared.mptWatchdog ??= new Watchdog())

export function onBlocked(listener: Listener): () => void {
  const { listeners } = watch()
  listeners.add(listener)
  return () => listeners.delete(listener)
}
