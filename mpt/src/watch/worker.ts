// The process that plays tests, see `entry.ts`. It serves one run of Vitest after another and keeps its servers.
import { pathToFileURL } from "node:url"
import { init, runBaseTests, setupEnvironment } from "vitest/worker"
import type { SharedByTests } from "../execute.ts"
import { PACKAGE } from "../paths.ts"
import type { Environment, Renew } from "./pool.ts"

type State = Parameters<typeof runBaseTests>[1]
type Traces = Parameters<typeof runBaseTests>[2]

// Vitest and tests may replace these.
const { exit } = process
const send = process.send!.bind(process)
const KEPT = [`${PACKAGE}src/`, "/node_modules/"]

// Only types come from the modules that tests use. Loading them here would make a second copy of each class.
const shared = globalThis as SharedByTests

let previous: State["evaluatedModules"] | undefined

process.on("disconnect", () => exit(1))
process.on("error", () => exit(1))

function prepare(message: Partial<Renew & Environment>): void {
  if (message.mptRenew) shared.mptSessions?.renew(message.mptRenew)
  if (message.mptEnvironment) Object.assign(process.env, message.mptEnvironment)
}

/** Vitest evaluates only test files again, but a file that a test imports may have changed too. */
function forgetScenes(): void {
  for (const [id, module] of previous?.idToModuleMap ?? []) {
    if (!KEPT.some((part) => id.includes(part) || id.includes(pathToFileURL(part).href))) previous!.invalidateModule(module)
  }
}

async function play(method: "run" | "collect", state: State, traces: Traces): Promise<void> {
  forgetScenes()
  await runBaseTests(method, state, traces)
  // What a stopped test sends after its run would never be answered, and Vitest would wait for the answer.
  await shared.mptPlaying
  previous = state.evaluatedModules
}

function serve(): void {
  process.on("message", prepare)
  init({
    post: (message) => void send(message),
    on: (callback) => void process.on("message", callback),
    off: (callback) => void process.off("message", callback),
    setup: setupEnvironment,
    runTests: (state, traces) => play("run", state, traces),
    collectTests: (state, traces) => play("collect", state, traces),
    teardown: () => {
      process.removeAllListeners("message")
      serve()
    },
  })
}

serve()
