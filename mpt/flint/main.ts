import { existsSync, readFileSync } from "node:fs"
import { availableParallelism, freemem } from "node:os"
import { basename, dirname, join } from "node:path"
import type { Outcome, RunFile } from "../src/protocol.ts"
import { type Engine, findEngine, prepare } from "../src/engines.ts"
import { type Finished, type Report, save } from "../src/execute.ts"
import { Failure, messageOf, Stopped } from "../src/failure.ts"
import { projectOf, writeWhole } from "../src/files.ts"
import { emptyRunFile, run, type Trial } from "../src/run.ts"
import { Session } from "../src/session.ts"
import { PACKAGE } from "../src/paths.ts"
import { type Abilities, play, probe, probeJumps, type Verdict } from "./play.ts"
import { COMMIT, flintTests, testPaths } from "./source.ts"
import { parseSpec } from "./spec.ts"
import { type Result, summary } from "./summary.ts"

/** What vanilla does with Flint's tests, written by `mpt flint record`. The keys are paths without `.json`. */
export interface Vanilla {
  flint: string
  minecraft: string
  /** Tests that vanilla does not pass every time. */
  outdated: Record<string, string>
  /** Tests that this layer cannot play on any engine. */
  unsupported: Record<string, string>
  /** Tests that vanilla passes only when `/tick freeze` holds the world between two ticks. */
  needsFreeze: Record<string, string>
}

const VANILLA = join(PACKAGE, "flint/vanilla.json")
const MEMORY_PER_SERVER = 2.5 * 1024 ** 3
/** Only a limit for a server that hangs, so it allows for a very busy machine. */
const MILLISECONDS_PER_TICK = 20
/** Longer tests are recorded once per way and not in every round. */
const LONG = 10_000
/** Some tests compare the UUID of the player, which an offline server makes from the name. */
const PLAYERS = ["flintmc_testbot"]

export async function flint(targets: string[], engines: string[], runs: number): Promise<number> {
  const project = projectOf(PACKAGE)
  const folder = flintTests(project)
  const all = testPaths(folder).map((path) => path.replace(/\.json$/, ""))
  if (targets[0] === "record") return record(new Suite(folder, project, findEngine("vanilla")), all, runs)

  const wanted = targets.map((target) => target.replace(/\.json$/, ""))
  const chosen = all.filter((path) => wanted.length === 0 || wanted.some((part) => path.includes(part)))
  if (chosen.length === 0) throw new Failure("error", `no test of Flint has "${targets.join('" or "')}" in its path`)
  const vanilla = readVanilla()
  const current = chosen.filter((path) => !(path in vanilla.outdated))
  // Whoever asks for outdated tests only wants to see them fail.
  const outdated = current.length ? chosen.filter((path) => path in vanilla.outdated) : []
  let green = true
  for (const name of new Set(engines)) {
    const started = Date.now()
    const suite = new Suite(folder, project, findEngine(name))
    const results = await suite.runAll(current.length ? current : chosen, vanilla)
    console.log(summary(results, name, outdated.length, Date.now() - started))
    green &&= results.every(({ report }) => report.outcome === "pass")
  }
  return green ? 0 : 1
}

function readVanilla(): Vanilla {
  const vanilla = existsSync(VANILLA) ? (JSON.parse(readFileSync(VANILLA, "utf8")) as Vanilla) : undefined
  if (vanilla?.flint !== COMMIT) throw new Failure("error", "no vanilla results for this version of Flint, run: mpt flint record")
  return vanilla
}

/** Every round starts a fresh server and another order, so a result that depends on the tests before it shows up. */
async function record(suite: Suite, paths: string[], rounds: number): Promise<number> {
  const vanilla: Vanilla = { flint: COMMIT, minecraft: "", outdated: {}, unsupported: {}, needsFreeze: {} }
  const broken: string[] = []
  const long = new Set(paths.filter((path) => suite.isLong(path)))
  const play = async (rounds: number, found: Record<string, string>, abilities?: Partial<Abilities>) => {
    const candidates = paths.filter((path) => !(path in vanilla.outdated || path in vanilla.unsupported))
    const failures = new Map<string, string[]>()
    for (let round = 0; round < rounds; round++) {
      const started = Date.now()
      const start = Math.floor((round * candidates.length) / rounds)
      const order = [...candidates.slice(start), ...candidates.slice(0, start)].filter((path) => round === 0 || !long.has(path))
      const results = await suite.runAll(order, undefined, abilities)
      for (const { path, report, minecraft } of results) {
        if (minecraft !== "unknown") vanilla.minecraft = minecraft
        if (report.outcome === "error" || report.outcome === "setup-failed") broken.push(`${path}: ${report.reason}`)
        else if (report.outcome === "unsupported" && !abilities) vanilla.unsupported[path] = report.reason!
        else if (report.outcome !== "pass") failures.set(path, [...(failures.get(path) ?? []), report.reason!])
      }
      for (const [path, reasons] of [...failures].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const runs = long.has(path) ? 1 : rounds
        found[path] = reasons.length < runs ? `random, ${reasons.length} of ${runs} runs: ${reasons[0]}` : reasons[0]!
      }
      writeWhole(VANILLA, `${JSON.stringify(vanilla, undefined, 2)}\n`)
      console.log(`round ${round + 1} of ${rounds}: ${results.length} tests in ${((Date.now() - started) / 1000).toFixed(1)} s`)
    }
  }
  await play(rounds, vanilla.outdated)
  await play(Math.ceil(rounds / 2), vanilla.needsFreeze, { freeze: false, fill: false })
  const [outdated, unsupported, needsFreeze] = [vanilla.outdated, vanilla.unsupported, vanilla.needsFreeze].map((found) => Object.keys(found).length)
  console.log(`${paths.length} tests: ${outdated} outdated, ${unsupported} that MPT cannot play, ${needsFreeze} that need /tick freeze`)
  for (const line of broken) console.log(`broke, so this run of it does not count: ${line}`)
  return broken.length ? 1 : 0
}

/** Flint's tests on one engine. Many tests share a warm server. */
class Suite {
  readonly #folder: string
  readonly #project: string
  readonly #engine: Engine

  constructor(folder: string, project: string, engine: Engine) {
    this.#folder = folder
    this.#project = project
    this.#engine = engine
  }

  isLong(path: string): boolean {
    return parseSpec(this.#text(path)).lastTick >= LONG
  }

  #text(path: string): string {
    return readFileSync(join(this.#folder, `${path}.json`), "utf8")
  }

  async runAll(paths: string[], vanilla: Vanilla | undefined, without: Partial<Abilities> = {}): Promise<Result[]> {
    await prepare(this.#engine)
    const affordable = Math.min(Math.floor(freemem() / MEMORY_PER_SERVER), Math.floor(availableParallelism() / 4))
    const workers = Math.min(paths.length, Math.max(1, Number(process.env.MPT_WORKERS ?? affordable)))
    const waiting = [...paths]
    const results: Result[] = []
    const work = async () => {
      await using server = new Server(this.#engine, without)
      // Outside of any test, so that a server that cannot start is one message.
      await server.abilities()
      for (let path = waiting.shift(); path !== undefined; path = waiting.shift()) {
        const finished = await this.#run(path, server, vanilla)
        results.push({ path, minecraft: finished.file.engine.minecraft, report: this.#save(finished) })
      }
    }
    await Promise.all(Array.from({ length: workers }, work))
    return results.sort((a, b) => (a.path < b.path ? -1 : 1))
  }

  #save(finished: Finished): Report {
    return save(finished, this.#engine.name, { project: this.#project })
  }

  async #run(path: string, server: Server, vanilla: Vanilla | undefined): Promise<Finished> {
    const test = { file: join(this.#project, "flint", dirname(path)), name: basename(path) }
    const verdicts: Verdict[] = []
    let trial: Trial
    try {
      const spec = parseSpec(this.#text(path))
      const abilities = await server.abilities()
      if (vanilla && path in vanilla.unsupported) throw new Failure("unsupported", vanilla.unsupported[path]!)
      const reason = vanilla && !abilities.freeze && vanilla.needsFreeze[path]
      if (reason) throw new Failure("unsupported", "without /tick freeze vanilla does not pass this test either")
      const timeout = 30_000 + spec.lastTick * MILLISECONDS_PER_TICK
      trial = await server.run(test, { timeout, players: PLAYERS }, (context) => play(context, spec, abilities, verdicts))
    } catch (error) {
      trial = { file: emptyRunFile(test, server.hello(this.#engine.name)), stopped: error instanceof Error ? error : new Error(String(error)) }
    }
    const log = server.failureLog()
    return { file: judge(trial, verdicts, vanilla?.minecraft), ...(log && { log }) }
  }
}

function judge({ file, stopped }: Trial, verdicts: Verdict[], minecraft: string | undefined): RunFile {
  const end = (outcome: Outcome, reason?: string) => Object.assign(file, { outcome }, reason === undefined ? {} : { reason })
  if (minecraft && file.engine.minecraft !== "unknown" && file.engine.minecraft !== minecraft) {
    return end("unsupported", `runs Minecraft ${file.engine.minecraft}, and the tests were tried on ${minecraft}`)
  }
  if (verdicts.length) {
    file.comparison = { equal: !stopped, expected: {}, expectedChecks: verdicts.map(({ name, expected }) => ({ name, value: expected })) }
  }
  if (stopped instanceof Stopped) {
    if (file.comparison) file.comparison.first = stopped.difference
    const wrong = verdicts.find(({ expected, actual }) => expected !== actual)
    return end("fail", wrong ? `${wrong.name}: expected ${wrong.expected}, got ${wrong.actual}` : messageOf(stopped))
  }
  if (stopped) return end(stopped instanceof Failure ? stopped.outcome : "error", messageOf(stopped))
  return verdicts.length ? end("pass") : end("error", "the test checks nothing")
}

/** A server that is replaced when a test breaks it. */
class Server {
  readonly #engine: Engine
  readonly #without: Partial<Abilities>
  #session: Session | undefined
  #abilities: Abilities | undefined
  #unstartable: Error | undefined

  constructor(engine: Engine, without: Partial<Abilities>) {
    this.#engine = engine
    this.#without = without
  }

  hello(name: string): RunFile["engine"] {
    const unknown = { protocol: 0, engine: name, engineVersion: "unknown", minecraft: "unknown", capabilities: [], extensions: [] }
    return this.#session?.hello ?? unknown
  }

  async abilities(): Promise<Abilities> {
    if (!this.#abilities) {
      let found: Omit<Abilities, "jumps"> | undefined
      let jumps = false
      const { stopped } = await this.run({ file: "", name: "probe" }, { players: PLAYERS }, async (context) => (found = await probe(context)))
      if (!found) throw stopped ?? new Failure("error", "the server did not answer the first commands")
      if (found.gamerule) await this.run({ file: "", name: "probe" }, { players: PLAYERS }, async (context) => (jumps = await probeJumps(context)))
      this.#abilities = { ...found, jumps, ...this.#without }
    }
    return this.#abilities
  }

  async run(...[test, options, body]: [Parameters<typeof run>[1], Parameters<typeof run>[2], Parameters<typeof run>[3]]): Promise<Trial> {
    const trial = await run(await this.#warm(), test, options, body)
    // Without a single operation it was the reset that failed: vanilla cannot empty the Nether, so a new server has to.
    if (!trial.stopped || trial.file.operations.length) return trial
    await this.#session?.close()
    return run(await this.#warm(), test, options, body)
  }

  failureLog(): string | undefined {
    return this.#session?.broken ? this.#session.log : undefined
  }

  async #warm(): Promise<Session> {
    if (this.#unstartable) throw this.#unstartable
    if (this.#session && !this.#session.broken) return this.#session
    await this.#session?.close()
    try {
      return (this.#session = await Session.start(this.#engine))
    } catch (error) {
      throw (this.#unstartable = error as Error)
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.#session?.close()
  }
}
