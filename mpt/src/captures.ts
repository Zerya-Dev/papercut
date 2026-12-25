import { execFile } from "node:child_process"
import { createReadStream } from "node:fs"
import { open, readdir, readFile, stat } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"
import type { Comparison, Network, NetworkRequest, Packet, PacketDifference, PacketSource, Recording } from "../viewer/shared/network.ts"
import type { TestRef } from "../viewer/shared/runner.ts"
import { Failure } from "./failure.ts"
import { PACKAGE } from "./paths.ts"
import { Supervised } from "./process.ts"
import type { RunProgress } from "./runner.ts"

const REPOSITORY = dirname(PACKAGE.replace(/\/$/, ""))
const REFERENCE = "vanilla"
const RECORDED = "-recorded"
const CAPTURE = /^\w[\w.-]*\/\d{1,9}$/
const EVERYTHING = "1000000000"
const KEPT = 5
const TAIL = 1024
const SHOWN_LOG = 5
const LOOK_MS = 200

export interface CaptureOptions {
  /** The folder with the captures. */
  home?: string
  /** The command of the proxy, without its arguments. */
  proxy?: string[]
  /** The engines that record, in the form of `MPT_ENGINES`. */
  engines?: string
  /** What the files of tests are relative to. */
  project?: string
}

/** Answers questions about packets with what the proxy recorded, see `mpt/proxy`. */
export class Captures implements PacketSource {
  readonly #home: string
  readonly #proxy: string[]
  readonly #engines: string
  readonly #project: string
  readonly #answers = new Map<string, Promise<Omit<Network & { state: "ready" }, "record">>>()

  readonly #finishing = new Map<string, Promise<void>>()
  /** What is being recorded right now. Its packets are not whole yet. */
  #unfinished: { engine: string; since: number } | undefined

  constructor({ home, proxy, engines, project }: CaptureOptions = {}) {
    this.#home = resolve(home ?? (process.env.MPT_CAPTURES || join(REPOSITORY, ".mpt/captures")))
    this.#proxy = proxy ?? [join(PACKAGE, "java/run"), "proxy"]
    this.#engines = engines ?? join(PACKAGE, "proxy/engines.json")
    this.#project = project ?? REPOSITORY
  }

  async network(request: NetworkRequest): Promise<Network> {
    const engine = request.engine.replace(RECORDED, "")
    const own = await this.#newest(engine, request.name)
    const record = await this.#recordable(engine, request.name, own)
    if (!own) return { state: "none", record }
    const reference = engine === REFERENCE ? undefined : await this.#referenceFor(own, request.name)
    const folders = [own, ...(reference ? [reference] : [])]
    for (const { capture } of folders) await this.#finish(capture)
    const key = JSON.stringify([request.name, request.player, ...await Promise.all(folders.map(async (each) => [each, await this.#sizes(each.capture)]))])
    let answer = this.#answers.get(key)
    if (!answer) {
      answer = this.#read(request, own, reference)
      this.#answers.set(key, answer)
      if (this.#answers.size > KEPT) this.#answers.delete(this.#answers.keys().next().value!)
      answer.catch(() => this.#answers.delete(key))
    }
    return { ...await answer, record }
  }

  async packet(capture: string, n: number): Promise<string | undefined> {
    const lines = createReadStream(`${await this.#existing(capture)}.jsonl`, "utf8")
    try {
      for await (const line of createInterface(lines)) if (line.startsWith(`{"n":${n},`)) return line
      return undefined
    } finally {
      lines.destroy()
    }
  }

  async bytes(capture: string, n: number): Promise<string> {
    // The proxy also takes paths below the current folder, so it is asked only about what is here.
    await this.#existing(capture)
    return (JSON.parse(await this.#ask("show", capture, String(n), "--hex")) as { hex: string }).hex
  }

  /** The open engine first, because its packets can be read before the reference has started. */
  async *record(request: NetworkRequest, signal: AbortSignal): AsyncGenerator<RunProgress> {
    const engine = request.engine.replace(RECORDED, "")
    if (!await this.records(engine)) throw new Failure("error", `nothing records the packets of ${request.engine}`)
    const test = { file: request.file, name: request.name }
    yield { kind: "started", test }
    yield* this.#capture(engine, test, signal)
    const others = signal.aborted ? [] : (await this.#recordable(engine, request.name, await this.#newest(engine, request.name))).slice(1)
    for (const other of others) yield* this.#capture(other, test, signal)
    if (!signal.aborted) yield { kind: "finished", test, outcome: "explored" }
  }

  async *#capture(engine: string, { file, name }: TestRef, signal: AbortSignal): AsyncGenerator<RunProgress> {
    if (signal.aborted) return
    yield { kind: "phase", name: `Starting ${engine} behind the proxy` }
    const [program, ...args] = this.#proxy
    const since = Date.now()
    this.#unfinished = { engine, since }
    let output = ""
    const hear = (text: string) => void (output += text)
    const recorder = new Supervised({
      command: [program!, ...args, "explore", join(this.#project, file), "-t", name, "-e", engine + RECORDED],
      cwd: this.#project,
      env: { MPT_ENGINES: this.#engines, MPT_CAPTURES: this.#home },
      onOutput: hear,
    })
    recorder.logOutput()
    recorder.stdout.on("data", hear)
    const stop = () => void recorder.stop().catch(() => {})
    signal.addEventListener("abort", stop)
    try {
      let isPlaying = false
      for (let hasEnded = false; !hasEnded; ) {
        hasEnded = await Promise.race([recorder.exited.then(() => true), sleep(LOOK_MS, false)])
        if (output) yield { kind: "log", text: output }
        output = ""
        if (!isPlaying && !hasEnded && (await this.#recordings(engine, name)).some(({ recorded }) => recorded >= since)) {
          isPlaying = true
          yield { kind: "phase", name: `Running the test on ${engine}` }
        }
      }
      const code = await recorder.exited
      if (signal.aborted) return
      await recorder.stop()
      await recorder.closed
      if (output) yield { kind: "log", text: output }
      if (code !== "0") throw new Failure("error", `recording the packets of ${engine} failed: ${recorder.log.filter(Boolean).slice(-SHOWN_LOG).join("\n") || `exit code ${code}`}`)
    } finally {
      this.#unfinished = undefined
      signal.removeEventListener("abort", stop)
      await recorder.stop()
    }
    yield { kind: "phase", name: `Reading the packets of ${engine}` }
    const own = await this.#newest(engine, name)
    if (own) await Promise.race([this.#finish(own.capture), new Promise((done) => signal.addEventListener("abort", done, { once: true }))])
  }

  async #read({ name, player }: NetworkRequest, own: Recording, reference: Recording | undefined): Promise<Omit<Network & { state: "ready" }, "record">> {
    const chosen = ["--test", name, ...(player ? ["--player", player] : []), "--json"]
    const [packets, comparison] = await Promise.all([
      this.#ask("list", own.capture, ...chosen, "--brief", "--limit", EVERYTHING),
      reference && this.#compare(reference, own, chosen).catch((error: Error) => ({ error: error.message })),
    ])
    const list = packets.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Packet)
    // The proxy accepts the name of a folder, and only with it chooses a connection by its player.
    const capture = await this.#connection(own.capture, player)
    return { state: "ready", capture, recorded: own.recorded, packets: list, ...(comparison && { comparison }) }
  }

  async #compare(reference: Recording, own: Recording, chosen: string[]): Promise<Comparison> {
    const { a, differences } = JSON.parse(await this.#ask("compare", reference.capture, own.capture, ...chosen)) as { a: { capture: string }; differences: PacketDifference[] }
    return { reference: REFERENCE, capture: a.capture, recorded: reference.recorded, differences }
  }

  /** The folders of an engine in which this test ran, the newest first: `vanilla`, `vanilla-<label>` or `vanilla-<time>`. */
  async #recordings(engine: string, test: string): Promise<Recording[]> {
    const folders = (await readdir(this.#home).catch(() => [])).filter((name) => name === engine || name.startsWith(`${engine}-`))
    const found = await Promise.all(folders.map(async (capture) => {
      const lines = (await readFile(join(this.#home, capture, "tests"), "utf8").catch(() => "")).split("\n")
      const times = lines.filter(Boolean).map((line) => JSON.parse(line) as { at: number; test: string }).filter((line) => line.test === test)
      return times.map(({ at }) => ({ capture, recorded: at }))
    }))
    return found.flat().sort((a, b) => b.recorded - a.recorded)
  }

  async #newest(engine: string, test: string): Promise<Recording | undefined> {
    const before = this.#unfinished?.engine === engine ? this.#unfinished.since : Infinity
    return (await this.#recordings(engine, test)).find(({ recorded }) => recorded < before)
  }

  /** The newest recording of the reference in the same version of Minecraft. */
  async #referenceFor(own: Recording | undefined, test: string): Promise<Recording | undefined> {
    if (!own) return this.#newest(REFERENCE, test)
    const version = await this.#version(own.capture)
    const before = this.#unfinished?.engine === REFERENCE ? this.#unfinished.since : Infinity
    for (const each of await this.#recordings(REFERENCE, test)) {
      if (each.recorded >= before) continue
      const its = await this.#version(each.capture)
      if (!version || !its || its === version) return each
    }
    return undefined
  }

  async #version(capture: string): Promise<string | undefined> {
    await this.#finish(capture)
    const [first] = await this.#connections(capture)
    if (first === undefined) return undefined
    const lines = createReadStream(join(this.#home, capture, `${first}.jsonl`), "utf8")
    try {
      for await (const line of createInterface(lines)) return (JSON.parse(line) as { minecraft?: string }).minecraft
      return undefined
    } finally {
      lines.destroy()
    }
  }

  async records(engine: string): Promise<boolean> {
    return Object.hasOwn(JSON.parse(await readFile(this.#engines, "utf8")) as object, engine.replace(RECORDED, "") + RECORDED)
  }

  /** The open engine again, and the reference when it has no recording that fits. */
  async #recordable(engine: string, test: string, own: Recording | undefined): Promise<string[]> {
    if (!await this.records(engine)) return []
    if (engine === REFERENCE || !await this.records(REFERENCE) || await this.#referenceFor(own, test)) return [engine]
    return [engine, REFERENCE]
  }

  async #connections(capture: string): Promise<string[]> {
    return (await readdir(join(this.#home, capture))).filter((name) => /^\d+\.raw$/.test(name)).map((name) => name.replace(".raw", "")).sort((a, b) => Number(a) - Number(b))
  }

  /**
   * A server that was killed leaves packets that are not decoded yet. The first query decodes them, and a second query
   * at the same time would see only a part.
   */
  #finish(capture: string): Promise<void> {
    let finishing = this.#finishing.get(capture)
    if (!finishing) {
      finishing = this.#decode(capture).finally(() => this.#finishing.delete(capture))
      this.#finishing.set(capture, finishing)
    }
    return finishing
  }

  async #decode(capture: string): Promise<void> {
    const ended = await Promise.all((await this.#connections(capture)).map((number) => hasEnd(join(this.#home, capture, `${number}.jsonl`))))
    if (ended.includes(false)) await this.#ask("captures", capture)
  }

  async #sizes(capture: string): Promise<number[]> {
    return Promise.all((await this.#connections(capture)).map(async (number) => (await stat(join(this.#home, capture, `${number}.jsonl`))).size))
  }

  async #connection(capture: string, player: string | undefined): Promise<string> {
    const connections = (await this.#connections(capture)).map((number) => `${capture}/${number}`)
    for (const connection of connections) {
      for await (const line of createInterface(createReadStream(join(this.#home, `${connection}.jsonl`), "utf8"))) {
        const { phase, name, data } = JSON.parse(line) as { phase?: string; name?: string; data?: { name?: string } }
        if (phase === "login" && name === "hello" && (!player || data?.name === player)) return connection
        if (phase === "play") break
      }
    }
    throw new Failure("error", player ? `the capture ${capture} has no player ${player}` : `the capture ${capture} has no player`)
  }

  async #existing(capture: string): Promise<string> {
    if (!CAPTURE.test(capture)) throw new Failure("error", `"${capture}" is not a capture`)
    const path = join(this.#home, capture)
    if (!(await stat(`${path}.jsonl`).catch(() => undefined))?.isFile()) throw new Failure("error", `there is no capture ${capture}`)
    return path
  }

  /** What the proxy prints. A comparison that found differences ends with 1, but so does a proxy that did not start. */
  #ask(...question: string[]): Promise<string> {
    const [program, ...args] = this.#proxy
    return new Promise((done, failed) => {
      execFile(program!, [...args, ...question], { env: { ...process.env, MPT_CAPTURES: this.#home }, maxBuffer: Infinity }, (error, stdout, stderr) => {
        if (!error || ((error.code as unknown) === 1 && question[0] === "compare" && stdout.startsWith("{"))) return done(stdout)
        const lines = (stderr.trim() || stdout.trim()).split("\n")
        failed(new Failure("error", lines.findLast((line) => line.startsWith("error: "))?.slice("error: ".length) ?? (lines.slice(-SHOWN_LOG).join("\n") || error.message)))
      })
    })
  }
}

async function hasEnd(path: string): Promise<boolean> {
  const file = await open(path).catch(() => undefined)
  if (!file) return false
  try {
    const { size } = await file.stat()
    const { buffer, bytesRead } = await file.read(Buffer.alloc(TAIL), 0, TAIL, Math.max(0, size - TAIL))
    return buffer.toString("utf8", 0, bytesRead).trimEnd().split("\n").at(-1)!.includes('"end":')
  } finally {
    await file.close()
  }
}
