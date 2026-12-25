import { rmSync } from "node:fs"
import { join } from "node:path"
import type { Action, Difference, Pos } from "../protocol.ts"
import { AIR, formatPos } from "../blocks.ts"
import type { Engine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { firstDifference, show } from "../judge.ts"
import { describeRun, place } from "../reporter.ts"
import { firstMessageDifference, resultOf } from "../result.ts"
import { look } from "./look.ts"
import type { Played } from "./save.ts"
import { type Blocks, emptyScript, type Script, type Step } from "./script.ts"
import { Side } from "./side.ts"

export type Request =
  | { op: "place"; blocks: Blocks }
  | { op: "act"; player?: string; action: Action }
  | { op: "step"; ticks: number }
  | { op: "until"; blocks: Blocks; max: number }
  | { op: "look"; player?: string; corners?: Pos[] }
  | { op: "undo"; count: number }
  | { op: "reset" }
  | { op: "restart"; engine?: string }
  | { op: "load"; script: Script }
  | { op: "show" }
  | { op: "script" }
  | { op: "status" }

const MOST_LINES = 20

/** One script on one or more engines at once. Every answer says what is new and where the engines first differ. */
export class Live {
  readonly #sides: Side[]
  readonly #players: string[]
  readonly #runs: string
  #script: Script

  constructor(name: string, engines: Engine[], players: string[], project: string) {
    const test = { file: `${project}/live/${name}`, name: "live session" }
    this.#sides = engines.map((engine) => new Side(engine, test, project))
    this.#players = players
    this.#runs = join(project, ".mpt/runs/live", name)
    this.#script = emptyScript(players)
  }

  async start(): Promise<string> {
    // The viewer would compare the engines of this session with those of an earlier one.
    rmSync(this.#runs, { recursive: true, force: true })
    await this.#replay()
    return this.#status()
  }

  async close(): Promise<void> {
    await Promise.all(this.#sides.map((side) => side.close()))
  }

  async answer(request: Request): Promise<string> {
    switch (request.op) {
      case "place":
        return this.#place(request.blocks)
      case "act":
        return this.#act(request.player ?? this.#script.players[0]!, request.action)
      case "step":
        return this.#do({ kind: "step", ticks: request.ticks })
      case "until":
        return this.#do({ kind: "until", blocks: request.blocks, max: request.max })
      case "look":
        return this.#look(request.player ?? this.#script.players[0]!, request.corners ?? [])
      case "undo": {
        const undone = this.#script.steps.splice(Math.max(0, this.#script.steps.length - request.count))
        await this.#replay()
        return this.#describeAll(`undid ${undone.length}, ${this.#script.steps.length} left`)
      }
      case "reset":
        this.#script = emptyScript(this.#players)
        await this.#replay()
        return this.#describeAll("empty world")
      case "restart": {
        const sides = this.#sides.filter(({ engine }) => !request.engine || engine.name === request.engine)
        if (!sides.length) throw new Failure("error", `${request.engine} is not in this session`)
        await Promise.all(sides.map((side) => side.restart().then(() => side.play(this.#script))))
        return this.#describeAll(`restarted ${sides.map(({ engine }) => engine.name).join(" and ")}, ${this.#replayed()}`)
      }
      case "load":
        this.#script = request.script
        await this.#replay()
        return this.#describeAll(this.#replayed())
      case "show":
        return this.#sides.map(({ file }) => describeRun(file)).join("\n\n")
      case "script":
        return JSON.stringify({ script: this.#script, run: this.#sides.find(({ engine }) => engine.reference)?.file } satisfies Played)
      case "status":
        return this.#status()
    }
  }

  async #place(blocks: Blocks): Promise<string> {
    const before = this.#script.scene
    const scene = { ...before, ...blocks }
    for (const [pos, state] of Object.entries(blocks)) if (state === AIR) delete scene[pos]
    this.#script.scene = scene
    await this.#replay()
    if (this.#sides.every(({ file }) => file.outcome === "setup-failed")) {
      const reason = this.#sides[0]!.trouble
      this.#script.scene = before
      await this.#replay()
      throw new Failure("setup-failed", `nothing placed, ${reason}`)
    }
    const count = Object.keys(scene).length
    return this.#describeAll(`scene of ${count} ${count === 1 ? "block" : "blocks"}${this.#script.steps.length ? `, ${this.#replayed()}` : ""}`)
  }

  async #act(player: string, action: Action): Promise<string> {
    const step: Step = { kind: "act", player, action }
    if (this.#script.players.includes(player)) {
      const answer = await this.#do(step)
      return `${answer}\n(the server handles it in the next step)`
    }
    this.#script.players.push(player)
    this.#script.steps.push(step)
    await this.#replay()
    return this.#describeAll(`${player} joined, ${this.#replayed()}`)
  }

  async #do(step: Step): Promise<string> {
    const before = new Map(this.#sides.map((side) => [side, side.file.lastTick]))
    const [met] = await Promise.all(this.#sides.map((side) => side.apply(step)))
    this.#script.steps.push(step.kind === "until" ? { ...step, met: met! } : step)
    return this.#describe((side) => before.get(side)!)
  }

  async #replay(): Promise<void> {
    await Promise.all(this.#sides.map((side) => side.play(this.#script)))
  }

  #replayed(): string {
    const count = this.#script.steps.length
    return `played ${count} ${count === 1 ? "operation" : "operations"} again`
  }

  #describeAll(what: string): string {
    return `${what}\n${this.#describe(() => 0)}`
  }

  /** What is new after a tick, once if every engine did the same. */
  #describe(since: (side: Side) => number): string {
    const answers = this.#sides.map((side) => ({ name: side.engine.name, text: news(side, since(side)) }))
    const same = answers.every(({ text }) => text === answers[0]!.text)
    const lines = same ? [answers[0]!.text] : answers.map(({ name, text }) => `${name}: ${text}`)
    return [...lines, ...this.#verdict(), ...this.#hints()].join("\n")
  }

  #verdict(): string[] {
    const [first, ...others] = this.#sides
    return others.flatMap((side) => {
      const names = [first!.engine.name, side.engine.name] as const
      const blocks = firstDifference(first!.file, side.file)
      const messages = firstMessageDifference(first!.file, side.file)
      if (!blocks && !messages && (first!.trouble || side.trouble)) return []
      return [
        ...(blocks ? describe("first differ", names, blocks) : [`${names.join(" and ")} changed the same blocks so far`]),
        ...(messages ? describe("sent different messages, first", names, messages) : []),
      ]
    })
  }

  #hints(): string[] {
    return this.#sides.flatMap(({ engine, trouble, outdated }) => {
      if (outdated) return [`${engine.name} was built again since it started, use it with: mpt live restart -e ${engine.name}`]
      return trouble ? [`${engine.name} stopped, go on with: mpt live undo, reset or restart`] : []
    })
  }

  #look(player: string, corners: Pos[]): string {
    if (!this.#script.players.includes(player)) throw new Failure("error", `${player} is not in the world`)
    const answers = this.#sides.map((side) => {
      const view = side.view(player)
      const [from, to] = corners
      const text = from && !to ? (view.get(formatPos(from)) ?? AIR) : look(view, from && to ? [from, to] : undefined)
      return { name: side.engine.name, text: `tick ${side.file.lastTick}, ${player} sees\n${text}` }
    })
    const same = answers.every(({ text }) => text === answers[0]!.text)
    return same ? answers[0]!.text : answers.map(({ name, text }) => `${name}: ${text}`).join("\n")
  }

  #status(): string {
    const { players, scene, steps } = this.#script
    const lines = this.#sides.map(({ engine, file, trouble, report }) => {
      const state = trouble ? `stopped, ${trouble}` : `tick ${file.lastTick}`
      return `${engine.name} (Minecraft ${file.engine.minecraft}): ${state}, run file ${report ? place(report.runFile) : "missing"}`
    })
    lines.push(`players ${players.join(", ")}, ${Object.keys(scene).length} blocks in the scene, ${steps.length} operations`)
    return [...lines, ...this.#hints()].join("\n")
  }
}

function describe(what: string, [first, second]: readonly [string, string], { tick, where, expected, actual }: Difference): string[] {
  return [`${first} and ${second} ${what} at tick ${tick}, ${where}`, `  ${first}: ${show(expected)}`, `  ${second}: ${show(actual)}`]
}

function news({ file, trouble }: Side, since: number): string {
  const lines: string[] = []
  const changes = Object.entries(resultOf(file).changes)
  const several = changes.length > 1
  const seen = new Map<string, string[]>()
  const note = (line: string, player: string) => seen.set(line, [...(seen.get(line) ?? []), player])
  for (const [player, list] of changes) {
    for (const { tick, pos, state } of list) if (tick > since) note(`  tick ${tick}  ${formatPos(pos)}  ${state}`, player)
    for (const event of file.observed[player]!) {
      if (event.kind === "message" && event.tick > since) note(`  tick ${event.tick}  message "${event.text}"`, player)
    }
  }
  for (const [line, players] of seen) lines.push(several && players.length < changes.length ? `${line}  (only ${players.join(", ")})` : line)
  const tickOf = (line: string) => Number(/tick (\d+)/.exec(line)![1])
  lines.sort((a, b) => tickOf(a) - tickOf(b))
  if (lines.length > MOST_LINES) lines.splice(MOST_LINES, Infinity, `  and ${lines.length - MOST_LINES} more, see: mpt live show`)
  const time = file.lastTick > since && since > 0 ? `tick ${since} to ${file.lastTick}` : `tick ${file.lastTick}`
  const nothing = file.lastTick > since && !lines.length ? ", nothing changed" : ""
  return [`${time}${nothing}`, ...lines, ...(trouble ? [`  stopped: ${trouble}`] : [])].join("\n")
}
