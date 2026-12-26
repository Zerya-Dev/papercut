import { fileURLToPath } from "node:url"
import type { Engine, Recording } from "../engines.ts"
import type { Behaviour } from "./world.ts"

const script = (name: string) => fileURLToPath(new URL(name, import.meta.url))

export interface FakeOptions {
  minecraft?: string
  reference?: boolean
  /** Ignores a lost driver and a closed stdin. */
  stubborn?: boolean
  /** A file that grows by one byte with every server, for `unstable`. */
  starts?: string
  /** A file with the tests that it is known not to support. */
  unsupported?: string
  /** How many milliseconds each tick takes. */
  tickTime?: number
  /** From the second test on, the server waits until this file exists. */
  gate?: string
  /** Shows up in the command line of both processes, so that a test can find them. */
  marker?: string
  /** Where the runner shall write the names of the tests. */
  tests?: string
  /** The server writes the methods of all requests to `ready.json.rec` in its folder. */
  recording?: Recording
  /** Globs of its source code. */
  watch?: string[]
}

export function fakeEngine(behaviour: Behaviour, options: FakeOptions = {}): Engine {
  const extra = [...(options.stubborn ? ["--stubborn"] : []), ...(options.marker ? [`--marker=${options.marker}`] : [])]
  const starts = options.starts ? [`--starts=${options.starts}`] : []
  const tickTime = options.tickTime ? [`--tick-time=${options.tickTime}`] : []
  const gate = options.gate ? [`--gate=${options.gate}`] : []
  const tests = options.tests ? [`--tests=${options.tests}`] : []
  return {
    name: behaviour,
    server: [process.execPath, script("server.ts"), behaviour, options.minecraft ?? "26.4.1", ...extra, ...starts, ...tickTime, ...gate, ...tests],
    player: [process.execPath, script("player.ts"), ...extra],
    gateway: [process.execPath, script("gateway.ts"), ...extra],
    cwd: process.cwd(),
    reference: options.reference ?? false,
    ...(options.recording && { recording: options.recording }),
    ...(options.watch && { watch: options.watch }),
    ...(options.unsupported && { unsupported: options.unsupported }),
  }
}
