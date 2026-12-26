import { blockName, parseBlock } from "@mpt/scene/block"
import { AIR, byPosition, changesAt, keyOf, stateAt, type Timeline, timeline } from "@mpt/scene/time"
import { lastOf } from "./once.ts"
import type { Operation, RunFile, Source } from "../../../src/protocol.ts"
import { contrast } from "./block.ts"
import { judgeChecks } from "./checks.ts"
import { effectTick } from "./world.ts"

export type StepKind = "scene" | "join" | "leave" | "use" | "break" | "move" | "hold" | "command" | "spawn" | "give" | "restart" | "pack" | "other" | "time" | "check" | "change" | "end"

export interface Step {
  id: string
  kind: StepKind
  /** `done` for what is not a check: it has no verdict. */
  state: "done" | "pass" | "fail" | "flaky" | "not-reached"
  title: string
  /** The moment after the step. */
  tick: number
  /** The last tick that belongs to it, only when time passes. */
  until?: number
  /** The block it is about. */
  key?: string
  /** Who saw it, when that is not the same for all. */
  player?: string
  /** Where the test asked for it. */
  source?: Source
  /** The one of two servers that this is about. */
  server?: string
  lines: StepLine[]
}

export interface StepLine {
  text: string
  where?: string
  /** Only when it is not as expected. */
  expected?: string
  actual?: string
}

/** The runner puts one of its own words before some reasons. */
export const plainReason = (reason: string): string => reason.replace(/^(?:unsupported|invalid): /, "")

/** The scene is there after this tick: `run.ts` places it in the first one. */
const FIRST_TICK = 1

/** The whole course of a test: what it did, how time passed, and everything that was checked, one line for each tick. */
export function stepsOf(run: RunFile, players: readonly string[]): Step[] {
  const steps: Step[] = []
  const views = new Map(Object.entries(run.observed).map(([player, events]) => [player, timeline(run.scene, events)]))
  const checks = [...tickChecks(run, players), ...namedChecks(run)].sort((a, b) => a.tick - b.tick)
  const joined = run.operations.filter((operation): operation is Extract<Operation, { kind: "join" | "leave" }> => operation.kind === "join" && operation.tick === 0)
  if (run.scene.length > 0 || run.operations.length > 0) {
    const first = Math.min(FIRST_TICK, run.lastTick)
    steps.push({
      id: "scene", kind: "scene", state: "done", tick: first, title: `Place the scene, ${amount(run.scene.length, "block")}`,
      lines: joined.map(({ player }) => ({ text: `${player} joins` })),
    })
  }
  /** Where the test let the time pass, which is what made the changes. */
  let passing: Source | undefined
  const takeUntil = (tick: number) => {
    while (checks.length > 0 && checks[0]!.tick <= tick) steps.push({ ...(passing && { source: passing }), ...checks.shift()! })
  }
  run.operations.forEach((operation, index) => {
    if (operation.kind === "join" && joined.includes(operation)) return
    takeUntil(operation.tick)
    const source = operation.source && { source: operation.source }
    if (operation.kind === "step") passing = operation.source
    if (operation.kind === "step") {
      const { tick, ticks, until } = operation
      const waited = until?.blocks.map(({ pos, state }) => `${state} at ${keyOf(pos)}`).join(" and ")
      steps.push({
        id: `operation ${index}`, kind: "time", state: "done", tick: tick + 1, until: tick + ticks, lines: [], ...source,
        title: waited ? `Wait ${amount(ticks, "tick")} for ${waited}` : `${amount(ticks, "tick")} ${ticks === 1 ? "passes" : "pass"}`,
      })
      return
    }
    const target = operation.kind === "act" && "pos" in operation.action ? keyOf(operation.action.pos) : undefined
    steps.push({
      id: `operation ${index}`, kind: kindOf(operation), state: "done",
      tick: effectTick(operation, run), title: titleOf(operation, views), lines: [], ...source, ...(target && { key: target }),
    })
  })
  takeUntil(run.lastTick)
  steps.push(...checks.map((step): Step => (step.kind === "change" ? step : { ...step, state: "not-reached", tick: run.lastTick })))
  return withEnd(steps, run)
}

/** A difference that no check above shows, or the reason why the test did not end. */
function withEnd(steps: Step[], run: RunFile): Step[] {
  const { outcome, reason, comparison, lastTick } = run
  if (["pass", "recorded", "explored", "unconfirmed"].includes(outcome) || steps.some(({ state }) => state === "fail")) return steps
  const first = outcome === "fail" ? comparison?.first : undefined
  if (!first) return [...steps, { id: "end", kind: "end", state: outcome === "flaky" ? "flaky" : outcome === "unsupported" ? "not-reached" : "fail", tick: lastTick, title: plainReason(reason ?? outcome), lines: [] }]
  const step: Step = { id: "first", kind: "check", state: "fail", tick: first.tick, title: first.where, lines: [{ text: first.where, expected: text(first.expected), actual: text(first.actual) }] }
  const next = steps.findIndex(({ tick }) => tick > first.tick)
  return steps.toSpliced(next < 0 ? steps.length : next, 0, step)
}

/** The same rule as `changesIn` in `mpt/src/result.ts`: a block counts when it looks different than a tick before. */
function tickChecks(run: RunFile, players: readonly string[]): Step[] {
  const compared = comparesBlocks(run)
  return players.flatMap((player) => {
    const actual = timeline(run.scene, run.observed[player] ?? [])
    const expected = compared ? timeline(run.scene, run.comparison!.expected[player] ?? []) : undefined
    const ticks = [...new Set([...actual.changeTicks, ...(expected?.changeTicks ?? [])])]
    return ticks.map((tick): Step => {
      const changes = comparedChanges(actual, expected, tick)
      const wrong = changes.filter(({ equal }) => !equal)
      const state = !expected ? "done" : wrong.length > 0 ? "fail" : "pass"
      const key = (wrong[0] ?? (changes.length === 1 ? changes[0] : undefined))?.key
      return {
        id: `tick ${tick} ${player}`, kind: expected ? "check" : "change", state, tick, title: titleOfChanges(wrong.length > 0 ? wrong : changes),
        lines: changes.toSorted((a, b) => Number(a.equal) - Number(b.equal)).map(lineOf),
        ...(key && { key }), ...(players.length > 1 && { player }),
      }
    })
  })
}

/** The checks that the test itself wrote. Those of one tick that passed are one step. */
function namedChecks(run: RunFile): Step[] {
  const all = judgeChecks(run).map(({ name, got, wanted, state }, index): Step => {
    const common = { id: `check ${index}`, kind: "check" as const, state, title: name }
    if (!got) return { ...common, tick: run.lastTick + 1, lines: [{ text: `${name}: ${text(wanted!.value)}` }] }
    const { tick, value, source } = got
    return {
      ...common, tick, ...(source && { source }),
      lines: [state === "fail" ? { text: name, expected: wanted ? text(wanted.value) : "no such check", actual: text(value) } : { text: `${name}: ${text(value)}` }],
    }
  })
  const [steps, missing] = [all.slice(0, run.checks.length), all.slice(run.checks.length)]
  const folded = [...Map.groupBy(steps, ({ tick, state }) => `${tick} ${state}`).values()].flatMap((group) =>
    group[0]!.state === "fail" || group.length === 1 ? group : [{ ...group[0]!, title: amount(group.length, "check"), lines: group.flatMap(({ lines }) => lines) }])
  return [...folded, ...missing]
}

export interface ComparedChange {
  key: string
  before: string
  /** Undefined when this side has no change here. */
  expected: string | undefined
  actual: string | undefined
  equal: boolean
}

export function comparedChanges(actual: Timeline, expected: Timeline | undefined, tick: number): ComparedChange[] {
  if (!expected) return changesAt(actual, tick).map(({ key, before, after }) => ({ key, before, expected: undefined, actual: after, equal: true }))
  const seen = new Map(changesAt(actual, tick).map((change) => [change.key, change]))
  const wanted = new Map(changesAt(expected, tick).map((change) => [change.key, change]))
  const both = [...seen.keys()]
  const missing = [...wanted.keys()].filter((key) => !seen.has(key))
  return (missing.length > 0 ? [...both, ...missing].sort(byPosition) : both).map((key) => {
    const [got, want] = [seen.get(key)?.after, wanted.get(key)?.after]
    return { key, before: (seen.get(key) ?? wanted.get(key))!.before, expected: want, actual: got, equal: got === want }
  })
}

/** The runner names every player in `expected`, and nobody when only the checks of the test count. */
export function comparesBlocks({ comparison }: RunFile): boolean {
  return comparison !== undefined && !comparison.distributions && (Object.keys(comparison.expected).length > 0 || !comparison.expectedChecks?.length)
}

/** The first tick in which two runs of a test are not the same. */
export const partingTick = lastOf((a: Timeline, b: Timeline): number | undefined => {
  const ticks = [...new Set([...a.changeTicks, ...b.changeTicks])].sort((left, right) => left - right)
  return ticks.find((tick) => comparedChanges(a, b, tick).some(({ equal }) => !equal))
})

function lineOf({ key, before, expected, actual, equal }: ComparedChange): StepLine {
  if (equal) return { where: key, text: happening(before, (actual ?? expected)!) }
  const sides = expected && actual ? contrast(expected, actual) : { expected: expected && shortest(before, expected), actual: actual && shortest(before, actual) }
  return { where: key, text: blockName(expected && expected !== AIR ? expected : before === AIR ? (actual ?? expected)! : before), expected: sides.expected ?? "no change", actual: sides.actual ?? "no change" }
}

function shortest(before: string, after: string): string {
  const [from, to] = [parseBlock(before), parseBlock(after)]
  if (from.name !== to.name) return after
  return Object.entries(to.props).filter(([name, value]) => from.props[name] !== value).map((pair) => pair.join("=")).join(", ") || after
}

function titleOfChanges(changes: readonly ComparedChange[]): string {
  const says = ({ before, expected, actual, equal }: ComparedChange) => {
    if (!equal && expected === undefined) return `${blockName(before === AIR ? actual! : before)} stays as it was`
    return happening(before, (expected ?? actual)!)
  }
  const [[first, same] = ["", []]] = Map.groupBy(changes, says)
  const others = changes.length - same.length
  return `${same.length > 1 ? `${same.length} × ` : ""}${first}${others > 0 ? `, and ${others.toLocaleString("en")} more` : ""}`
}

const SAYINGS: Record<string, string> = {
  "powered true": "turns on", "powered false": "turns off", "lit true": "lights up", "lit false": "goes out", "open true": "opens", "open false": "closes",
  "extended true": "extends", "extended false": "pulls back", "locked true": "is locked", "locked false": "is unlocked",
}

/** `comparator turns on`, for people who do not read block states. */
function happening(before: string, after: string): string {
  if (before === AIR) return `${blockName(after)} appears`
  if (after === AIR) return `${blockName(before)} is gone`
  const [from, to] = [parseBlock(before), parseBlock(after)]
  if (from.name !== to.name) return `${from.name} becomes ${to.name}`
  const changed = Object.entries(to.props).filter(([name, value]) => from.props[name] !== value)
  const [only] = changed
  const saying = changed.length === 1 && only ? SAYINGS[only.join(" ")] : undefined
  return `${to.name} ${saying ?? changed.map(([name, value]) => `${name} ${from.props[name] ?? "none"} → ${value}`).join(", ")}`
}

const BREAKING = { all: "breaks", start: "starts to break", stop: "is done with", "give-up": "stops breaking" }

const KNOWN: ReadonlySet<string> = new Set(["join", "leave", "use", "break", "move", "hold", "command", "spawn", "give", "restart", "pack"])

/** A newer runner may write kinds that this viewer has never heard of. */
function kindOf(operation: Operation): StepKind {
  const kind = operation.kind === "act" ? operation.action.kind : operation.kind
  if (kind === "use-ahead") return "use"
  if (kind === "select") return "hold"
  if (kind === "stop" || kind === "start") return "restart"
  return KNOWN.has(kind) ? (kind as StepKind) : "other"
}

function titleOf(operation: Operation, views: ReadonlyMap<string, Timeline>): string {
  if (operation.kind === "join") return `${operation.player} joins`
  if (operation.kind === "leave") return `${operation.player} leaves`
  if (operation.kind === "spawn") return `${operation.type} appears at ${operation.pos.join(" ")}`
  if (operation.kind === "give") return `${operation.player} gets ${operation.count} ${operation.item}`
  if (operation.kind === "restart") return "The server restarts"
  if (operation.kind === "stop") return operation.killed ? "The server is killed" : "The server stops"
  if (operation.kind === "start") return "The server starts again"
  if (operation.kind === "pack") return `The data pack ${operation.name} changes`
  if (operation.kind !== "act") return JSON.stringify(operation)
  const { player, action, tick } = operation
  const view = views.get(player)
  const block = (pos: [number, number, number]) => (view ? blockName(stateAt(view, keyOf(pos), tick)) : "a block")
  switch (action.kind) {
    case "use":
      return `${player} clicks ${block(action.pos)} at ${keyOf(action.pos)}`
    case "break":
      return `${player} ${BREAKING[action.phase ?? "all"]} ${block(action.pos)} at ${keyOf(action.pos)}`
    case "say":
      return `${player} says ${action.text}`
    case "pick":
      return `${player} picks ${block(action.pos)} at ${keyOf(action.pos)}`
    case "respawn":
      return `${player} comes back`
    case "move":
      return `${player} moves to ${action.to.join(" ")}`
    case "hold":
      return `${player} takes ${action.count} ${action.item}`
    case "select":
      return `${player} selects slot ${action.slot + 1}`
    case "use-ahead":
      return `${player} clicks ahead`
    case "command":
      return `${player} runs /${action.text}`
    case "attack":
      return `${player} hits ${action.entity}`
    case "interact":
      return `${player} uses ${action.entity}`
    case "click":
      return `${player} clicks slot ${action.slot} of ${action.window}`
    case "close":
      return `${player} closes ${action.window}`
    default:
      return `${player}: ${JSON.stringify(action)}`
  }
}

const text = (value: unknown): string => (typeof value === "string" ? value : (JSON.stringify(value) ?? "nothing"))
const amount = (number: number, one: string): string => `${number.toLocaleString("en")} ${one}${number === 1 ? "" : "s"}`

export interface ServerSteps {
  name: string
  steps: readonly Step[]
}

/** All steps of the first server, and in their place those that went wrong only on the second. */
export function stepsOfBoth(first: ServerSteps, second: ServerSteps): Step[] {
  const isSame = (a: Step, b: Step) => a.tick === b.tick && a.player === b.player && (a.id === b.id || a.title === b.title)
  const onlyOn = (own: ServerSteps, other: ServerSteps) =>
    new Set(own.steps.filter((step) => step.state === "fail" && !other.steps.some((each) => each.state === "fail" && isSame(step, each))))
  const [ofFirst, ofSecond] = [onlyOn(first, second), onlyOn(second, first)]
  const steps = first.steps.map((step) => (ofFirst.has(step) ? { ...step, server: first.name } : step))
  for (const step of ofSecond) {
    const next = steps.findIndex(({ tick }) => tick > step.tick)
    steps.splice(next < 0 ? steps.length : next, 0, { ...step, id: `${second.name} ${step.id}`, server: second.name })
  }
  return steps
}
