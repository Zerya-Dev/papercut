import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { Failure } from "./failure.ts"
import { describedEngines } from "./outside/describe.ts"

export interface Engine {
  name: string
  /** `{workdir}` becomes an empty temporary folder that belongs to this process alone. */
  server: string[]
  player: string[]
  /** Lets people join for `mpt codegen`. */
  gateway?: string[]
  cwd: string
  /** Commands that must succeed before the first start. They may take their time, for example to build something. */
  before?: string[][]
  /** Builds the server program. `mpt watch` runs it when a file that matches `watch` changes. */
  build?: string[]
  /** Globs relative to `cwd`, for example "src/*.rs". */
  watch?: string[]
  /** What to do when the server program is missing. */
  hint?: string
  /** It is driven through commands, so tests that need a driver are `unsupported`. */
  withoutDriver?: boolean
  /** The file that describes a server that MPT did not write. */
  description?: string
  /** MPT needs it for itself, and people do not compare servers with it. */
  internal?: boolean
  /** Benchmarks run this one instead: a release build, or the server without a driver. */
  measured?: Partial<Engine>
  /** A file with the tests that it is known not to support, see `gaps.ts`. */
  unsupported?: string
  /** Expected results may be recorded from it. */
  reference?: boolean
  /** For a server that records what it does, so that `mpt why` can ask what happened inside. */
  recording?: Recording
}

/**
 * Commands about a recording, run in `cwd`. An argument that is `{place}`, the block in question, or `{origin}`, the
 * corner of the scene, becomes three numbers, and so does `{world}`, the sum of both. `{tick}` and `{recording}` become one.
 */
export interface Recording {
  /** Where the server writes it, for example "{workdir}/server.rec". */
  file: string
  /** Their output is part of the answer, so it should be a few lines. */
  questions: string[][]
  /** These are only named, for whoever wants to know more. */
  more?: string[][]
}

const repository = fileURLToPath(new URL("../..", import.meta.url))
const player = [resolve(repository, "mpt/java/run"), "player"]
const gateway = [resolve(repository, "mpt/java/run"), "proxy", "gateway"]
const buildPlayer = [resolve(repository, "mpt/java/run"), "build", "player"]

const described = describedEngines(player, buildPlayer)

const builtin: Engine[] = [
  {
    name: "papercut",
    // Otherwise a binary from before the last edit could pass.
    before: [["just", "build"], buildPlayer],
    server: ["./papercut"],
    unsupported: resolve(repository, "mpt/engines/papercut.unsupported.txt"),
    player,
    gateway,
    cwd: repository,
    measured: { before: [buildPlayer], server: [".blood/bench/papercut"], hint: "build it with: just mpt-bench" },
    build: ["just", "build"],
    watch: ["workspace.blood", "app/**/*.blood", "pkg/**/*.blood"],
    recording: {
      file: "{workdir}/ready.json.rec",
      questions: [["./papercut", "trace", "{place}", "1", "{tick}", "--origin", "{origin}", "--recording", "{recording}"]],
      more: [
        ["./papercut", "inputs", "1", "{tick}", "--recording", "{recording}"],
        ["./papercut", "ticks", "--tick", "{tick}", "--recording", "{recording}"],
      ],
    },
  },
  {
    name: "vanilla",
    before: [["mpt/java/run", "build-vanilla"]],
    server: ["mpt/java/run", "vanilla", "{workdir}"],
    player,
    gateway,
    cwd: repository,
    reference: true,
    measured: { ...described.find(({ name }) => name === "vanilla-commands"), name: "vanilla", reference: false },
  },
  ...described,
]

/** `MPT_ENGINES` names a JSON file with more engines, `{ "name": { "server": [...] } }`, relative to that file. */
export function loadEngines(file = process.env.MPT_ENGINES): Map<string, Engine> {
  const engines = new Map(builtin.map((engine) => [engine.name, engine]))
  if (file) {
    const extra = JSON.parse(readFileSync(file, "utf8")) as Record<string, Partial<Engine> & Pick<Engine, "server">>
    for (const [name, engine] of Object.entries(extra)) {
      const unsupported = engine.unsupported && { unsupported: resolve(dirname(file), engine.unsupported) }
      engines.set(name, { player, gateway, ...engine, ...unsupported, name, cwd: resolve(dirname(file), engine.cwd ?? ".") })
    }
  }
  return engines
}

/** The engines of this run, also when Vitest was started directly, for example by an editor. */
export const chosenEngines = (): string[] => (process.env.MPT_ENGINE ?? "papercut").split(",")

export function findEngine(name: string): Engine {
  const engines = loadEngines()
  const engine = engines.get(name)
  if (!engine) throw new Failure("error", `unknown engine "${name}", known: ${[...engines.keys()].join(", ")}`)
  return process.env.MPT_BENCH ? { ...engine, ...engine.measured } : engine
}

/** Runs once before any test, so that a missing program is one message instead of one for each test. */
export async function prepare(engine: Engine): Promise<void> {
  for (const [program, ...args] of engine.before ?? []) {
    try {
      await promisify(execFile)(program!, args, { cwd: engine.cwd })
    } catch (error) {
      const { stderr, message } = error as Error & { stderr?: string }
      throw new Failure("error", `cannot start ${engine.name}: ${stderr?.trim() || message}`)
    }
  }
  const missing = missingProgram(engine)
  if (missing) {
    const hint = engine.hint && missing === resolve(engine.cwd, engine.server[0]!) ? `, ${engine.hint}` : ""
    throw new Failure("error", `cannot start ${engine.name}: ${missing} does not exist${hint}`)
  }
}

/** Whether its test player can start while `before` still runs. `mpt/java/run` builds itself, others may be built there. */
export const hasEarlyPlayer = (engine: Engine): boolean => !engine.before || engine.player === player

/** What this engine lacks to be started. Its `before` may still build the rest. */
export const lacking = (engine: Engine): string | undefined => (engine.before ? undefined : missingProgram(engine))

/** The first program this engine names by path that does not exist. */
function missingProgram(engine: Engine): string | undefined {
  return [engine.server[0]!, engine.player[0]!]
    .filter((program) => program.includes("/"))
    .map((program) => resolve(engine.cwd, program))
    .find((program) => !existsSync(program))
}
