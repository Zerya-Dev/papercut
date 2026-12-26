import { availableParallelism, freemem } from "node:os"

// Each worker holds one server and one JVM for the test players.
const MEMORY_PER_WORKER = 2.5 * 1024 ** 3

// Starting that JVM costs as much as running many scenes, so few files are faster in one worker.
const FILES_PER_WORKER = 8

const chosen = (): number | undefined => (process.env.MPT_WORKERS ? Number(process.env.MPT_WORKERS) : undefined)

export function workersFor(files: number, engines: readonly string[] = []): number {
  // Tests for a chain start servers all the time, so one more JVM is nothing beside them.
  const filesPerWorker = engines.some((engine) => engine.includes("+")) ? 1 : FILES_PER_WORKER
  const affordable = Math.min(Math.floor(freemem() / MEMORY_PER_WORKER), Math.floor(availableParallelism() / 4))
  return Math.max(1, Math.min(files, chosen() ?? Math.min(affordable, Math.ceil(files / filesPerWorker))))
}

/** Recording starts two JVMs in every worker, again and again. */
export const recordingWorkers = (): number => Math.min(2, chosen() ?? 2)
