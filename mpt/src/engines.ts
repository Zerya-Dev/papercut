import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { Failure } from "./failure.ts"
import { describedEngines } from "./outside/describe.ts"
import { Supervised } from "./process.ts"

/** A command with words for people, such as "Building papercut". */
export interface NamedCommand {
  command: string[]
  doing: string
}

export interface Engine {
  name: string
  /** `{workdir}` becomes an empty temporary folder that belongs to this process alone. */
  server: string[]
  player: string[]
  /** Lets people join for `mpt codegen`. */
  gateway?: string[]
  /** Makes chunks for `mpt worldgen`, see "World generation" in docs/protocol.md. */
  generator?: { command: string[]; before?: (string[] | NamedCommand)[] }
  cwd: string
  /** Commands that must succeed before the first start. They may take their time, for example to build something. */
  before?: (string[] | NamedCommand)[]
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
  /** The servers that follow each other on the same world: each start of the server goes on to the next, and the last stays. */
  chain?: Engine[]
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
/** The test players that MPT comes with. */
export const PLAYER = [resolve(repository, "mpt/java/run"), "player"]
const gateway = [resolve(repository, "mpt/java/run"), "proxy", "gateway"]
const buildPlayer = { command: [resolve(repository, "mpt/java/run"), "build", "player"], doing: "Preparing the test players" }

const described = describedEngines(PLAYER, buildPlayer)

const builtin: Engine[] = [
  {
    name: "papercut",
    // Otherwise a binary from before the last edit could pass.
    before: [{ command: ["just", "build"], doing: "Building papercut" }, buildPlayer],
    server: ["./papercut"],
    generator: { command: ["./generator"], before: [["just", "extract"], ["blood", "build", "--release", "generator.main", "-o", "./generator"]] },
    unsupported: resolve(repository, "mpt/engines/papercut.unsupported.txt"),
    player: PLAYER,
    gateway,
    cwd: repository,
    measured: {
      before: [{ command: ["blood", "build", "--release", "papercut.main", "-o", ".blood/bench/papercut"], doing: "Building papercut for speed" }, buildPlayer],
      server: [".blood/bench/papercut"],
    },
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
    before: [{ command: ["mpt/java/run", "build-vanilla"], doing: "Preparing vanilla" }],
    server: ["mpt/java/run", "vanilla", "{workdir}"],
    generator: { command: ["mpt/java/run", "generator"] },
    player: PLAYER,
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
      engines.set(name, { player: PLAYER, gateway, ...engine, ...unsupported, name, cwd: resolve(dirname(file), engine.cwd ?? ".") })
    }
  }
  return engines
}

/** The engines of this run, also when Vitest was started directly, for example by an editor. */
export const chosenEngines = (): string[] => (process.env.MPT_ENGINE ?? "papercut").split(",")

/** `vanilla+papercut` begins with vanilla, and Papercut goes on with its world after the first restart of a test. */
export function findEngine(name: string): Engine {
  const engines = loadEngines()
  const chain = name.split("+").map((part) => {
    const engine = engines.get(part)
    if (!engine) throw new Failure("error", `unknown engine "${part}", known: ${[...engines.keys()].join(", ")}`)
    return process.env.MPT_BENCH ? { ...engine, ...engine.measured } : engine
  })
  return chain.length === 1 ? chain[0]! : chained(name, chain)
}

function chained(name: string, chain: Engine[]): Engine {
  const { server, player, cwd } = chain[0]!
  return { name, server, player, cwd, chain, ...(chain.some(({ withoutDriver }) => withoutDriver) && { withoutDriver: true }) }
}

/** Something in `before` did not work. */
export class Unprepared extends Failure {
  readonly doing: string
  readonly output: string

  constructor(engine: string, doing: string, output: string) {
    super("error", `cannot start ${engine}: ${output}`)
    this.doing = doing
    this.output = output
  }
}

export interface PrepareOptions {
  /** With the words for each command as it begins. */
  onStep?(doing: string): void
  onOutput?(text: string): void
  signal?: AbortSignal
}

/** Runs once before any test, so that a missing program is one message instead of one for each test. */
export async function prepare(engine: Engine, options: PrepareOptions = {}): Promise<void> {
  for (const part of new Set(engine.chain)) await prepare(part, options)
  await runBefore(engine, engine.before, options)
  if (options.signal?.aborted) return
  const missing = missingProgram(engine)
  if (missing) {
    const hint = engine.hint && missing === resolve(engine.cwd, engine.server[0]!) ? `, ${engine.hint}` : ""
    throw new Failure("error", `cannot start ${engine.name}: ${missing} does not exist${hint}`)
  }
}

export async function runBefore(engine: Engine, commands: Engine["before"] = [], { onStep, onOutput, signal }: PrepareOptions = {}): Promise<void> {
  for (const step of commands) {
    if (signal?.aborted) return
    const { command, doing } = Array.isArray(step) ? { command: step, doing: `Preparing ${engine.name}` } : step
    onStep?.(doing)
    let errors = ""
    const process = new Supervised({ command, cwd: engine.cwd, onOutput: (text) => {
      errors += text
      onOutput?.(text)
    } })
    process.stdout.setEncoding("utf8").on("data", (text: string) => onOutput?.(text))
    const stop = () => void process.stop().catch(() => {})
    signal?.addEventListener("abort", stop)
    try {
      const code = await process.exited
      await process.stop()
      await process.closed
      if (signal?.aborted) return
      if (code !== "0") {
        throw new Unprepared(engine.name, doing, errors.trim() || `"${command.join(" ")}" ended with ${code}`)
      }
    } finally {
      signal?.removeEventListener("abort", stop)
    }
  }
}

/** Whether its test player can start while `before` still runs. `mpt/java/run` builds itself, others may be built there. */
export const hasEarlyPlayer = (engine: Engine): boolean => !engine.before || engine.player === PLAYER

/** What this engine lacks to be started. Its `before` may still build the rest. */
export const lacking = (engine: Engine): string | undefined => (engine.before ? undefined : missingProgram(engine))

/** The first program this engine names by path that does not exist. */
function missingProgram(engine: Engine): string | undefined {
  return [engine.server[0]!, engine.player[0]!]
    .filter((program) => program.includes("/"))
    .map((program) => resolve(engine.cwd, program))
    .find((program) => !existsSync(program))
}
