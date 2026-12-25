import { spawn } from "node:child_process"
import { existsSync, globSync } from "node:fs"
import { once } from "node:events"
import { availableParallelism, cpus, loadavg, totalmem } from "node:os"
import { basename, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { type Engine, findEngine, prepare } from "../engines.ts"
import { Failure, messageOf } from "../failure.ts"
import { projectOf } from "../files.ts"
import { DEFAULT_TESTS } from "../paths.ts"
import type { Acted } from "../protocol.ts"
import { TextReporter } from "../reporter.ts"
import { Rpc } from "../rpc.ts"
import { runTests } from "../start.ts"
import { Supervised } from "../process.ts"
import { type Bench, collectBenches } from "./bench.ts"
import { conclude, isSameWork } from "./conclude.ts"
import { type Host, startHost } from "./host.ts"
import { type Duration, Live, type Sample } from "./live.ts"
import { type BenchFile, describe, type Scene } from "./result.ts"
import { FEWEST_ROUNDS, middle } from "./stats.ts"
import { findUnfinished, fingerprint, pathOf, save } from "./store.ts"

export interface BenchRequest {
  engines: string[]
  /** Parts of paths. */
  files: string[]
  /** A part of the name. */
  name?: string | undefined
  full: boolean
  rounds?: number | undefined
  from?: string | undefined
}

interface Mode extends Duration {
  rounds: number
  least: number
}

const QUICK: Mode = { rounds: FEWEST_ROUNDS, warmUpSeconds: 3, seconds: 4, least: 0.25 }
const FULL: Mode = { rounds: 20, warmUpSeconds: 60, seconds: 60, least: 0.05 }
/** The first round is thrown away: the disk and the test players are still cold. */
const COLD_ROUNDS = 1
/** On a busy machine a scene may start only in part. Such a round is played again, whatever its speed was. */
const RETAKES = 2
/** A server that misses this many rounds in a row takes no further part. */
const MISSES_IN_A_ROW = 3
/** Guesses for the first estimate: a start with all joins, and what a scene takes besides its measuring. */
const START_SECONDS = 30
const SCENE_SECONDS = 10
const LONGEST_START_SECONDS = 300
const LONGEST_SCENE_SECONDS = 60

interface Contender {
  /** Unique, also if one engine takes part twice. */
  name: string
  engine: Engine
}

export interface Outcome {
  path: string
  text: string
  /** Every server played on to the end. */
  isWhole: boolean
}

export async function runBench(request: BenchRequest): Promise<Outcome> {
  process.env.MPT_BENCH = "1"
  const mode = request.full ? FULL : QUICK
  const rounds = request.rounds ?? mode.rounds
  if (rounds < FEWEST_ROUNDS) throw new Failure("error", `--rounds must be at least ${FEWEST_ROUNDS}: fewer give no usable comparison`)
  const from = resolve(request.from ?? DEFAULT_TESTS)
  const { benches, paths } = await load(from, request)
  const contenders = nameAll(request.engines)
  for (const { engine } of contenders) await prepare(engine)

  const { warmUpSeconds, seconds, least } = mode
  const file: BenchFile = {
    format: 1,
    started: new Date().toISOString(),
    mode: request.full ? "full" : "quick",
    rounds,
    played: 0,
    warmUpSeconds,
    seconds,
    least,
    asked: { files: request.files, ...(request.name !== undefined && { name: request.name }) },
    fingerprint: fingerprint(contenders.map(({ engine }) => engine), paths),
    machine: { processor: cpus()[0]?.model ?? "unknown", cores: availableParallelism(), memoryGb: Math.round(totalmem() / 1024 ** 3) },
    calm: true,
    leftOut: [],
    engines: contenders.map(({ name, engine }) => ({ name, engine: engine.name, version: "unknown" })),
    sessions: [],
    missed: [],
    scenes: [],
    comparisons: [],
  }
  return play(file, pathOf(projectOf(from), file), contenders, benches, paths, from)
}

/** Goes on with the newest run that did not reach its end. */
export async function continueBench(folder?: string): Promise<Outcome> {
  process.env.MPT_BENCH = "1"
  const from = resolve(folder ?? DEFAULT_TESTS)
  const { file, path } = findUnfinished(projectOf(from))
  const { benches, paths } = await load(from, file.asked)
  const contenders = nameAll(file.engines.map(({ engine }) => engine))
  for (const { engine } of contenders) await prepare(engine)
  if (fingerprint(contenders.map(({ engine }) => engine), paths) !== file.fingerprint) {
    throw new Failure("error", `a server or a scene changed since ${path} was started, so its rounds cannot be compared with new ones. Start a new run.`)
  }
  console.error(`going on with ${path}: ${file.played} of ${file.rounds} rounds are done`)
  return play(file, path, contenders, benches, paths, from)
}

function nameAll(engines: string[]): Contender[] {
  return engines.map((name, index) => {
    const twin = engines.slice(0, index).filter((other) => other === name).length
    return { name: twin ? `${name} (${twin + 1})` : name, engine: findEngine(name) }
  })
}

async function load(from: string, { files, name }: { files: string[]; name?: string | undefined }): Promise<{ benches: Bench[]; paths: string[] }> {
  if (!existsSync(from)) throw new Failure("error", `${from} does not exist`)
  const paths: string[] = []
  const benches: Bench[] = []
  for (const path of globSync("**/*.test.ts", { cwd: from }).sort()) {
    if (files.length && !files.some((part) => path.includes(basename(part)))) continue
    const own = await collectBenches(() => import(pathToFileURL(join(from, path)).href))
    const chosen = own.filter((bench) => bench.name.includes(name ?? ""))
    if (chosen.length) paths.push(join(from, path))
    benches.push(...chosen)
  }
  if (!benches.length) throw new Failure("error", "no bench has this name")
  // Players only join during a session, so scenes with few of them come first.
  return { benches: benches.sort((a, b) => a.players.length - b.players.length), paths }
}

async function play(file: BenchFile, path: string, contenders: Contender[], benches: Bench[], paths: string[], from: string): Promise<Outcome> {
  const unlock = await lockMachine()
  const crew = new Crew(contenders[0]!.engine)
  let active = contenders.filter(({ name }) => !hasGivenUp(file, name))
  let playedSeconds = 0
  let sessions = 0
  const until = (left: number, each: number, suffix = ""): string => {
    const seconds = left * active.length * each
    return `${duration(seconds)}${suffix}, until about ${new Date(Date.now() + seconds * 1000).toTimeString().slice(0, 5)}`
  }
  try {
    const first = file.played - COLD_ROUNDS
    const guess = START_SECONDS + benches.length * (file.warmUpSeconds + file.seconds + SCENE_SECONDS)
    console.error(`this takes ${until(file.rounds - first, guess)}`)
    console.error(`${path} is written after every round. If the run stops, go on with: just mpt-bench --continue`)
    if (!file.scenes.length) file.scenes = await checkFirst(from, benches, contenders)
    save(path, file)
    for (let round = first; round < file.rounds; round++) {
      if (fingerprint(contenders.map(({ engine }) => engine), paths) !== file.fingerprint) {
        throw new Failure("error", `a server or a scene changed during the run. The ${file.played} rounds before are in ${path}`)
      }
      const isCold = round < file.played
      // Whoever goes first in one round goes last in another.
      const start = (round + COLD_ROUNDS) % active.length
      for (const contender of [...active.slice(start), ...active.slice(0, start)]) {
        const started = performance.now()
        await playTwice(file, contender, crew, benches, isCold ? undefined : round)
        playedSeconds += (performance.now() - started) / 1000
        sessions++
      }
      if (!isCold) {
        file.played = round + 1
        active = active.filter(({ name }) => !hasGivenUp(file, name))
        conclude(file)
        save(path, file)
      }
      const left = file.rounds - round - 1
      const state = isCold ? "warmed up" : `round ${round + 1} of ${file.rounds}`
      console.error(left ? `${state}, ${until(left, playedSeconds / sessions, " to go")}` : state)
      const isPointless = active.length < Math.min(contenders.length, 2) || active[0] !== contenders[0]
      if (isPointless && left) {
        console.error("stopped early: there is nothing left to compare")
        break
      }
    }
  } finally {
    await crew.stop()
    unlock()
  }
  file.isEnded = true
  conclude(file)
  save(path, file)
  return { path, text: describe(file), isWhole: active.length === contenders.length }
}

function hasGivenUp(file: BenchFile, engine: string): boolean {
  if (file.played < MISSES_IN_A_ROW) return false
  const last = Array.from({ length: MISSES_IN_A_ROW }, (_, index) => file.played - 1 - index)
  return last.every((round) => file.missed.some((miss) => miss.engine === engine && miss.round === round))
}

function duration(seconds: number): string {
  const minutes = Math.ceil(seconds / 60)
  return minutes < 90 ? `about ${minutes} minutes` : `about ${(minutes / 60).toFixed(1)} hours`
}

/** Plays every scene as a test. A server that does less in a tick would otherwise look better. */
async function checkFirst(from: string, benches: Bench[], contenders: Contender[]): Promise<Scene[]> {
  const engines = [...new Set(contenders.map(({ engine }) => engine.name))]
  const scenes: Scene[] = []
  for (const bench of benches) {
    const reporter = new TextReporter()
    await runTests({ mode: "test", engines, from, name: bench.name, exact: true }, reporter)
    const scene: Scene = { name: bench.name, players: bench.players.length, correct: {}, samples: [], comparisons: [] }
    for (const { name, engine } of contenders) {
      const report = reporter.finished.find((finished) => finished.report.engine === engine.name)?.report
      const same = report?.outcome === "pass"
      scene.correct[name] = same ? { same } : { same, reason: report ? `${report.outcome}, ${report.reason}` : (reporter.problems[0] ?? "it was not tested") }
    }
    scenes.push(scene)
  }
  return scenes
}

/** One JVM with all test players, which a run of hours may have to replace. */
class Crew {
  readonly #engine: Engine
  #current: { process: Supervised; players: Rpc; isGone: boolean } | undefined

  constructor(engine: Engine) {
    this.#engine = engine
  }

  async players(): Promise<Rpc> {
    if (this.#current?.isGone) await this.stop()
    if (!this.#current) {
      const process = new Supervised({ command: this.#engine.player, cwd: this.#engine.cwd })
      const players = new Rpc("the test player", process.stdout, process.stdin)
      const current = { process, players, isGone: false }
      void process.exited.then((code) => {
        current.isGone = true
        players.fail(new Failure("error", `the test player exited with ${code}`))
      })
      this.#current = current
    }
    return this.#current.players
  }

  async stop(): Promise<void> {
    const current = this.#current
    this.#current = undefined
    await current?.process.stop()
  }
}

/** One accident must not cost a round, and a second one no more than this round. Without a round, nothing is kept. */
async function playTwice(file: BenchFile, contender: Contender, crew: Crew, benches: Bench[], round: number | undefined): Promise<void> {
  let accident: string | undefined
  for (const isLast of [false, true]) {
    try {
      await session(file, contender, crew, benches, round, accident)
      return
    } catch (error) {
      accident = messageOf(error)
      console.error(`${accident}\n${isLast ? "going on without this round" : "playing this round again"}`)
      if (round !== undefined) {
        for (const scene of file.scenes) scene.samples = scene.samples.filter((sample) => sample.round !== round || sample.engine !== contender.name)
      }
      // The players may be what is broken.
      await crew.stop()
    }
  }
  if (round !== undefined) file.missed.push({ round, engine: contender.name, reason: accident! })
}

async function session(file: BenchFile, contender: Contender, crew: Crew, benches: Bench[], round: number | undefined, accident?: string): Promise<void> {
  const load = loadavg()[0]!
  const players = await crew.players()
  const joined = new Set<string>()
  let host: Host | undefined
  const longest = LONGEST_START_SECONDS + benches.length * (1 + RETAKES) * (file.warmUpSeconds + file.seconds + LONGEST_SCENE_SECONDS)
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Failure("error", `the round did not end within ${duration(longest)}`)), longest * 1000)
  })
  const playAll = async (): Promise<void> => {
    host = await startHost(contender.engine)
    file.engines.find(({ name }) => name === contender.name)!.version = host.version
    const joins: number[] = []
    for (const [index, bench] of benches.entries()) {
      for (const player of bench.players) {
        if (joined.has(player)) continue
        joined.add(player)
        const from = performance.now()
        await players.request<Acted>("join", { player, port: host.port })
        joins.push(performance.now() - from)
      }
      const scene = file.scenes[index]!
      const known = scene.samples.filter((sample) => sample.engine === contender.name).map(({ changesPerTick }) => changesPerTick)
      let sample: Sample | undefined
      let retaken = -1
      do {
        sample = await measure(new Live(host, players, bench, file), scene, contender.name)
        retaken++
      } while (sample && known.length && retaken < RETAKES && !isSameWork(sample.changesPerTick, middle(known)))
      if (sample && round !== undefined) scene.samples.push({ round, engine: contender.name, retaken, ...sample })
    }
    if (round === undefined) return
    file.sessions.push({ round, engine: contender.name, load, startMs: host.startMs, joinMs: middle(joins), ...(accident && { accident }) })
  }
  const playing = playAll()
  try {
    await Promise.race([playing, timeout])
    await Promise.allSettled([...joined].map((player) => players.request("leave", { player })))
  } catch (error) {
    throw new Failure("error", `${[`${contender.name}: ${messageOf(error)}`, ...(host?.log.slice(-5) ?? [])].join("\n  ")}`)
  } finally {
    clearTimeout(timer)
    playing.catch(() => {})
    await host?.close()
  }
}

/** A scene that a server cannot play costs it that scene, not the whole run. */
async function measure(live: Live, scene: Scene, engine: string): Promise<Sample | undefined> {
  try {
    return await live.measure()
  } catch (error) {
    const correct = scene.correct[engine]!
    if (correct.same || correct.atFullSize) throw new Failure("error", `${scene.name}: ${messageOf(error)}`)
    return undefined
  }
}

/** The same lock as `just bench`: two benchmarks at once would measure each other. */
async function lockMachine(): Promise<() => void> {
  const holder = spawn("bash", ["-c", 'exec 9</etc/machine-id; flock -n 9 || { echo waiting; flock 9; }; echo locked; read -r _'], {
    stdio: ["pipe", "pipe", "inherit"],
  })
  holder.stdout.setEncoding("utf8")
  for (let text = ""; !text.includes("locked"); ) {
    const [chunk] = (await Promise.race([once(holder.stdout, "data"), once(holder, "exit").then(() => [undefined])])) as [string | undefined]
    if (chunk === undefined) throw new Failure("error", "cannot lock this machine for the benchmark")
    if (chunk.includes("waiting")) console.error("waiting for another benchmark on this machine to end")
    text += chunk
  }
  return () => holder.stdin.end()
}
