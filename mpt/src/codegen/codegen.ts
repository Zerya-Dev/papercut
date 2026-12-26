import { existsSync } from "node:fs"
import { basename, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { parseArgs } from "node:util"
import type { RunFile } from "../protocol.ts"
import { add, formatPos, parsePos } from "../blocks.ts"
import { type Engine, findEngine, loadEngines, prepare } from "../engines.ts"
import { save } from "../execute.ts"
import { Failure, messageOf } from "../failure.ts"
import { projectOf, readRun } from "../files.ts"
import { describeDifference, firstDifference, showsNothing } from "../judge.ts"
import { readTestFile, saveTest } from "../live/save.ts"
import type { Script } from "../live/script.ts"
import { Side } from "../live/side.ts"
import { DEFAULT_TESTS } from "../paths.ts"
import { place, TextReporter } from "../reporter.ts"
import { emptyRunFile, ORIGIN } from "../run.ts"
import type { Session } from "../session.ts"
import { Sessions } from "../sessions.ts"
import { type Block, Capture, isDeed, type Play } from "./capture.ts"
import { compose } from "./compose.ts"
import { Gateway, type Taken } from "./gateway.ts"

const HELP = `mpt codegen: play in the real game and get a test of it

  mpt codegen [name] [-e engine] [--view]
      Starts a server with a stone floor and prints the address. Join it with the normal game, in creative and
      without any mod. Build something, then use it. The game's chat takes these words, and the server never sees them:
        !start   the building is finished, from now on everything is an action of the test
        !undo    take back the last thing you did, or the !start
        !done    write the test. Leaving the game does the same, and so does Ctrl+C here
      Without !start the actions begin at the first click or step that activated something, for example a lever. Clicks
      that set up a repeater, a comparator or a note block still count as building. If nothing was activated, the last
      block that was placed or broken is the action.

      The test is played on the same server and written only if it does the same as you saw. Then vanilla records it.

  -e, --engine name   the server to play on, vanilla by default
  --title text        the name of the test, by default the name of the file
  --dir folder        where the test goes, by default mpt/tests
  --draft             do not record it on five fresh servers, one run is enough for now
  --view              open the viewer afterwards
  --port n            by default 25565, or any free port if that one is taken
  --host address      by default 127.0.0.1. With another address other people can join, and everyone is an operator`

const TICK = 50
const SLOW = 18
const USUAL_PORT = 25565
const FLOOR_RADIUS = 16
const FLOOR: Block = { state: "stone", short: "stone" }

const WELCOME = [
  "Everything you build here becomes a test.",
  "!start = the building is finished, now come the actions",
  "!undo = take back the last thing    !done = write the test",
]

interface Options {
  engine: Engine
  path: string
  title: string
  host: string
  port: number | undefined
}

export async function codegen(args: string[]): Promise<number | undefined> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      engine: { type: "string", short: "e", default: "vanilla" },
      title: { type: "string" },
      dir: { type: "string" },
      draft: { type: "boolean" },
      view: { type: "boolean" },
      port: { type: "string" },
      host: { type: "string", default: "127.0.0.1" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    console.log(HELP)
    return 0
  }
  if (positionals.length > 1) throw new Failure("error", `one name for the test, not ${positionals.length}`)
  const folder = resolve(values.dir ?? DEFAULT_TESTS)
  const name = positionals[0]?.replace(/\.test\.ts$/, "") ?? freeName(folder)
  const options: Options = {
    engine: findEngine(values.engine),
    path: resolve(folder, `${name}.test.ts`),
    title: values.title ?? basename(name).replaceAll(/[-_]+/g, " "),
    host: values.host,
    port: values.port === undefined ? undefined : portIn(values.port),
  }
  if (options.engine.withoutDriver) throw new Failure("unsupported", `mpt codegen needs a server with the MPT driver, and ${options.engine.name} has none. Without it the tick of each action is unknown`)
  // Refuses a name that is taken before the person starts to build.
  readTestFile(options.path, options.title)
  await prepare(options.engine)

  const seen = await playAndWrite(options)
  if (!seen) return 1
  const worked = values.draft || (await record(options, seen))
  if (values.view) return (await import("../open-viewer.ts")).view()
  return worked ? 0 : 1
}

function freeName(folder: string): string {
  for (let number = 1; ; number++) if (!existsSync(resolve(folder, `recorded-${number}.test.ts`))) return `recorded-${number}`
}

function portIn(text: string): number {
  const port = Number(text)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Failure("error", `not a port: "${text}"`)
  return port
}

/** Returns what the person saw, or nothing if no test came out of it. */
async function playAndWrite(options: Options): Promise<RunFile | undefined> {
  const { engine, path, title } = options
  const project = projectOf(process.cwd())
  const sessions = new Sessions()
  const gateway = new Gateway(engine)
  let recording: Recording | undefined
  try {
    console.log(`starting ${engine.name}`)
    const session = await sessions.get(engine, [])
    recording = new Recording(session, gateway, options)
    const play = await recording.run()

    console.log("playing the test again on the same server")
    const test = { file: path, name: title }
    let problem = ""
    for (const detail of ["short", "exact"] as const) {
      const { script, seen, split } = compose(play, detail)
      const person: RunFile = { ...emptyRunFile(test, session.hello), ...seen, operations: operationsOf(script) }
      const side = new Side(engine, test, project, sessions)
      await side.play(script)
      const difference = firstDifference(person, side.file)
      if (!side.trouble && !difference) {
        if (showsNothing(person)) throw new Failure("error", "no block changed after the building was finished, so the test would show nothing")
        console.log(`the actions start ${split}`)
        const run = engine.reference ? side.file : undefined
        console.log(saveTest(path, title, { script, run }))
        return person
      }
      if (detail === "short") {
        const reason = side.trouble ?? describeDifference(difference!)
        console.log(`the short version of the test gives another result (${reason}), trying one that repeats every action exactly`)
        continue
      }
      const report = save({ file: person }, `${engine.name}-person`, { project })
      problem = [
        side.trouble ? `the test stopped: ${side.trouble}` : `the test does not do what you saw: ${describeDifference(difference!)}`,
        `  the actions started ${split}`,
        `  you: ${place(report.runFile)}\n  the test: ${place(side.report!.runFile)}`,
      ].join("\n")
    }
    console.error(`no test written, ${problem}`)
    for (const { text } of play.missing) console.error(`  a test cannot do this yet: ${text}`)
    return undefined
  } finally {
    if (recording) process.off("SIGINT", recording.interrupt)
    await Promise.all([sessions.close(), gateway.close()])
  }
}

function operationsOf({ players, steps }: Script): RunFile["operations"] {
  let tick = 1
  return [
    ...players.map((player) => ({ tick: 0, kind: "join" as const, player })),
    ...steps.flatMap((step): RunFile["operations"] => {
      if (step.kind === "act") return [{ tick, ...step }]
      if (step.kind !== "step") return []
      tick += step.ticks
      return [{ tick: tick - step.ticks, ...step }]
    }),
  ]
}

/** One person in the game, from the start of the server to the end of the play. */
class Recording {
  readonly #session: Session
  readonly #gateway: Gateway
  readonly #options: Options
  readonly #floor = new Map<string, Block>()
  #capture: Capture
  #person: string | undefined
  #waiting: (Taken["events"][number] | { kind: "interrupted"; player: string; sent?: number })[] = []
  #isInterrupted = false
  /** The person is not on the server any more, and the gateway will say so. */
  #isLost = false
  #done = false

  constructor(session: Session, gateway: Gateway, options: Options) {
    this.#session = session
    this.#gateway = gateway
    this.#options = options
    for (let x = -FLOOR_RADIUS; x <= FLOOR_RADIUS; x++) {
      for (let z = -FLOOR_RADIUS; z <= FLOOR_RADIUS; z++) this.#floor.set(formatPos(add(ORIGIN, [x, 0, z])), FLOOR)
    }
    this.#capture = new Capture(this.#floor)
  }

  async run(): Promise<Play> {
    await this.#begin()
    const port = await this.#listen()
    process.once("SIGINT", this.interrupt)
    console.log(`join with Minecraft ${this.#session.hello.minecraft}: ${this.#options.host}:${port}`)
    if (!/^(127\.|localhost$|::1$)/.test(this.#options.host)) console.log("anyone who can reach this address can join, and every player is an operator")
    const [begun, firstTick] = [Date.now(), this.#session.tick]
    let next = begun
    while (!this.#done) {
      await sleep(Math.max(0, next - Date.now()))
      // After a pause of the machine the game goes on from here, it does not race to catch up.
      next = Math.max(next + TICK, Date.now() - TICK)
      await this.#session.within(this.#session.step(1), "a tick")
      await this.#listenTo(this.#session.tick)
    }
    const rate = ((this.#session.tick - firstTick) * 1000) / (Date.now() - begun)
    if (rate < SLOW) console.log(`the server ran at ${rate.toFixed(1)} ticks per second instead of 20. The test counts ticks, not time, so it is still exact`)
    await this.#sayGoodbye()
    return this.#capture.play
  }

  /** Until the test is written. The second Ctrl+C is the usual one, which ends everything at once. */
  readonly interrupt = (): void => {
    if (this.#person === undefined) process.exit(130)
    this.#isInterrupted = true
    console.log("finishing what was played, another Ctrl+C ends at once and without a test")
  }

  async #begin(): Promise<void> {
    await this.#session.reset("0", this.#options.title)
    await this.#session.scene([...this.#floor].map(([pos, { state }]) => ({ pos: parsePos(pos), state })))
    this.#capture = new Capture(this.#floor)
  }

  async #listen(): Promise<number> {
    const { host, port } = this.#options
    const open = (port: number) => this.#gateway.open(this.#session.port, host, port)
    if (port !== undefined) return open(port)
    return open(USUAL_PORT).catch(() => open(0))
  }

  async #listenTo(tick: number): Promise<void> {
    // Asked before, so that everything that was done before a Ctrl+C is in the answer.
    const isInterrupted = this.#isInterrupted
    const { sent, events } = await this.#gateway.take(tick)
    if (!this.#isLost) this.#capture.ticked(tick)
    for (const line of this.#gateway.news()) console.log(line)
    // Blocks belong to the tick that has ended, everything else to the next one.
    for (const { player, ...event } of events) if (event.kind === "block" && this.#isPlaying(player)) this.#capture.hear(player, event)
    this.#waiting.push(...events.filter(({ kind }) => kind !== "block"))
    if (isInterrupted) {
      this.#isInterrupted = false
      this.#waiting.push({ kind: "interrupted", player: this.#person ?? "" })
    }
    if (this.#person !== undefined && !(this.#person in sent) && !this.#isLost) {
      this.#isLost = true
      this.#waiting = this.#waiting.filter((event) => event.kind === "interrupted" || !isDeed(event))
      this.#capture.lost()
    }
    this.#session.guests = sent

    let [hasEvents, hasDeed] = [false, false]
    while (this.#waiting.length && !this.#done) {
      const { player, sent: before, ...event } = this.#waiting[0]!
      const isPlaying = this.#isPlaying(player)
      const isWord = event.kind === "chat" && event.text.startsWith("!") && isPlaying
      const isEnd = event.kind === "interrupted" || (event.kind === "left" && isPlaying)
      const needsTick = event.kind !== "interrupted" && isDeed(event) && isPlaying
      // Words and the end are about the world after the deeds before them. And a slow server gets many deeds at once,
      // but only one that has a tick to itself can be undone, or be the first action.
      if ((hasEvents && (isWord || isEnd)) || (hasDeed && needsTick)) {
        if (before !== undefined) this.#session.guests = { ...sent, [player]: before }
        return
      }
      this.#waiting.shift()
      if (event.kind === "interrupted") {
        if (this.#capture.isEmpty) process.exit(130)
        this.#done = true
        return
      }
      if (event.kind === "chat" && isWord) {
        await this.#obey(player, event.text)
        continue
      }
      hasEvents = true
      hasDeed ||= needsTick
      if (event.kind === "joined") await this.#joined(player)
      if (event.kind === "left") await this.#gateway.release(player)
      if (!isPlaying) continue
      this.#capture.hear(player, event)
      if (event.kind === "left") this.#left()
    }
  }

  // TODO: several people, once the actions of each go to a test player of its own.
  #isPlaying(player: string): boolean {
    return this.#person === undefined || this.#person === player
  }

  async #joined(player: string): Promise<void> {
    if (this.#person !== undefined) {
      await this.#gateway.kick(player, `${this.#person} is playing here, and there is only one place for now.`)
      return
    }
    this.#person = player
    console.log(`${player} joined`)
    for (const line of WELCOME) await this.#gateway.say(player, line)
  }

  #left(): void {
    if (!this.#capture.isEmpty) {
      console.log(`${this.#person} left, which counts as !done`)
      this.#done = true
      return
    }
    console.log(`${this.#person} left without doing anything, waiting for the next one`)
    this.#person = undefined
    this.#isLost = false
    this.#session.guests = {}
  }

  async #obey(player: string, text: string): Promise<void> {
    const tell = async (answer: string) => {
      console.log(answer)
      await this.#gateway.say(player, answer)
    }
    switch (text.trim().toLowerCase()) {
      case "!start":
        this.#capture.start()
        return tell(`Scene saved: ${this.#capture.built} blocks. Everything you do from now on is recorded as an action. Finish with !done`)
      case "!undo": {
        const undone = this.#capture.undo()
        if (undone?.blocks.length) await this.#session.scene(undone.blocks)
        return tell(undone ? `Undone: ${undone.what}` : "Nothing to undo")
      }
      case "!done":
        try {
          compose(this.#capture.play, "short")
        } catch (error) {
          return tell(`not yet: ${messageOf(error)}`)
        }
        this.#done = true
        return
      default:
        return tell(`Unknown command ${text}. Use !start, !undo or !done`)
    }
  }

  async #sayGoodbye(): Promise<void> {
    this.#session.guests = {}
    if (this.#person !== undefined) {
      await this.#gateway.kick(this.#person, "Thank you. Your test is being checked, look at the terminal.").catch(() => {})
    }
  }
}

/** Records the test like any other one, and says so when the played server is not like the reference. */
async function record({ engine, path, title }: Options, seen: RunFile): Promise<boolean> {
  const reference = engine.reference ? engine : [...loadEngines().values()].find((other) => other.reference)!
  if (reference !== engine) await prepare(reference)
  const reporter = new TextReporter()
  const { runTests } = await import("../start.ts")
  await runTests({ mode: "record", engines: [reference.name], runs: 5, from: path, name: title, exact: true }, reporter)
  console.log(reporter.text)
  const report = reporter.finished[0]?.report
  if (report?.outcome !== "recorded") return false
  const difference = reference === engine ? undefined : firstDifference(readRun(report.runFile), seen)
  if (difference) console.log(`${engine.name} differs from ${reference.name}: ${describeDifference(difference)}`)
  return true
}
