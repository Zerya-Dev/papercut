import { readFileSync } from "node:fs"
import { Session } from "node:inspector/promises"
import { setTimeout as sleep } from "node:timers/promises"
import { parentPort, workerData } from "node:worker_threads"
import type { Watched } from "./watchdog.ts"

const { beat, limit } = workerData as Watched
const counter = new Int32Array(beat)
// Native code, such as a synchronous child process, cannot be interrupted, so then the process has to go.
const INTERRUPT_LIMIT = 5_000
const STEPS = 20
const BEATS = 20
const RECOVERED = "recovered"
const MAIN_THREAD = `/proc/self/task/${process.pid}/stat`

// Counted and not measured, because a machine that stood still for a while is no blocked thread.
for (let last = -1, silent = 0; ; await sleep(limit / BEATS)) {
  const now = Atomics.load(counter, 0)
  if (now !== last) silent = 0
  else if (!waitsForDisk()) silent++
  if (silent > BEATS) {
    const place = await Promise.race([interrupt(now), giveUp()])
    if (!place) process.kill(process.pid, "SIGKILL")
    if (place !== RECOVERED) parentPort!.postMessage(place)
    silent = 0
  }
  last = now
}

async function giveUp(): Promise<undefined> {
  for (let beat = 0; beat < BEATS; ) {
    await sleep(INTERRUPT_LIMIT / BEATS)
    if (!waitsForDisk()) beat++
  }
}

/** A busy disk can hold a thread for more than ten seconds, but no code can loop there. Only Linux tells. */
function waitsForDisk(): boolean {
  try {
    return /\) D [^)]*$/.test(readFileSync(MAIN_THREAD, "utf8"))
  } catch {
    return false
  }
}

/** Ends what the main thread runs now, in a way that code there cannot catch, and says where that was. */
async function interrupt(stuckAt: number): Promise<string> {
  const session = new Session()
  session.connectToMainThread()
  try {
    await session.post("Debugger.enable")
    let place: string | undefined
    // A loop of promises may be caught between two rounds, outside of the code that caused it.
    for (let attempt = 0; !place && attempt < STEPS; attempt++) {
      const paused = new Promise<string>((resolve) =>
        session.once("Debugger.paused", ({ params }) => resolve(params.callFrames[0]!.callFrameId)),
      )
      await session.post(attempt === 0 ? "Debugger.pause" : "Debugger.stepInto")
      // Only a stack trace knows the lines of the source, because the running code was transformed.
      const { result } = await session.post("Debugger.evaluateOnCallFrame", {
        callFrameId: await paused,
        expression: "new Error().stack",
        returnByValue: true,
      })
      place = /(?:file:\/\/|\(|at |async )(\/(?!\S*\/node_modules\/)[^\s()]+:\d+):\d+/.exec(String(result.value))?.[1]
    }
    if (Atomics.load(counter, 0) !== stuckAt) return RECOVERED
    const terminated = session.post("Runtime.terminateExecution")
    await session.post("Debugger.resume").catch(() => {})
    await terminated.catch(() => {})
    return place ?? "an unknown place"
  } finally {
    // This also resumes a paused thread.
    session.disconnect()
  }
}
