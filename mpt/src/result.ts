import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { Difference, Event, Pos, RunFile } from "./protocol.ts"
import { AIR, comparePos, formatPos } from "./blocks.ts"
import type { Sample } from "./distribution.ts"

export type Change = Extract<Event, { kind: "block" }>
type Message = Extract<Event, { kind: "message" }>
export type Check = { name: string; value: unknown }

/** The part of a run that is compared, in one canonical form. */
export interface Result {
  scene: RunFile["scene"]
  /** Stands for a large scene in a recorded result with checks, and `scene` is empty then. */
  sceneHash?: string
  /** For each player, how the blocks changed in their view. */
  changes: Record<string, Change[]>
  checks: Check[]
  /** The checks of a repeated test, with the values of all repetitions. */
  samples?: Sample[]
}

export function resultOf(file: RunFile): Result {
  if (file.repeat !== undefined) {
    const samples = file.checks.map(({ name, value }) => ({ name, values: (value as number[]).toSorted((a, b) => a - b) }))
    return { scene: file.scene, changes: {}, checks: [], samples }
  }
  return {
    scene: file.scene,
    changes: Object.fromEntries(Object.entries(file.observed).map(([player, events]) => [player, changesIn(file.scene, events)])),
    checks: file.checks.map(({ name, value }) => ({ name, value })),
  }
}

/**
 * One line per block and tick, sorted, and only if the block looks different than a tick before. Servers send the
 * same state again after a click, and the order inside a tick means nothing (docs/protocol.md).
 */
export function changesIn(scene: RunFile["scene"], events: Event[]): Change[] {
  return changesOn(viewOf(scene), events)
}

const viewOf = (scene: RunFile["scene"]) => new Map(scene.map(({ pos, state }) => [formatPos(pos), state]))

function changesOn(view: Map<string, string>, events: Event[]): Change[] {
  const changes: Change[] = []
  for (const [tick, states] of byTick(events)) {
    const changed = [...states.values()].filter(({ pos, state }) => state !== (view.get(formatPos(pos)) ?? AIR))
    changes.push(...changed.sort((a, b) => comparePos(a.pos, b.pos)).map(({ pos, state }): Change => ({ tick, kind: "block", pos, state })))
    for (const { pos, state } of changed) view.set(formatPos(pos), state)
  }
  return changes
}

/** Hashes the changes that a player has seen, and reads each event only once. */
export class Digest {
  readonly #hash = createHash("sha256")
  readonly #view: Map<string, string>
  #read = 0

  constructor(scene: RunFile["scene"]) {
    this.#view = viewOf(scene)
  }

  /** `events` are all that the player has seen, up to the end of a tick. */
  of(events: Event[]): string {
    for (const { tick, pos, state } of changesOn(this.#view, events.slice(this.#read))) this.#hash.update(`${tick} ${formatPos(pos)} ${state}\n`)
    this.#read = events.length
    return this.#hash.copy().digest("hex").slice(0, 16)
  }
}

function byTick(events: Event[]): Map<number, Map<string, Change>> {
  const ticks = new Map<number, Map<string, Change>>()
  for (const event of events) {
    if (event.kind !== "block") continue
    if (!ticks.has(event.tick)) ticks.set(event.tick, new Map())
    ticks.get(event.tick)!.set(formatPos(event.pos), event)
  }
  return ticks
}

export function hashOf(scene: RunFile["scene"]): string {
  const hash = createHash("sha256")
  for (const { pos, state } of scene.toSorted((a, b) => comparePos(a.pos, b.pos))) hash.update(`${formatPos(pos)} ${state}\n`)
  return `${scene.length} blocks ${hash.digest("hex").slice(0, 16)}`
}

export function firstSceneDifference(expected: Result, actual: Result): string | undefined {
  if (expected.sceneHash !== undefined) {
    const hash = hashOf(actual.scene)
    if (hash === expected.sceneHash) return undefined
    return `${hash} instead of ${expected.sceneHash}. Either the test places something else now, or the server fills in other properties that the test left out`
  }
  const key = ({ pos }: { pos: Pos }) => formatPos(pos)
  const states = new Map(actual.scene.map((block) => [key(block), block.state]))
  for (const block of expected.scene) {
    const state = states.get(key(block))
    if (state !== block.state) return `${key(block)} should be ${block.state}, is ${state ?? "not in the scene"}`
  }
  const known = new Set(expected.scene.map(key))
  const extra = actual.scene.find((block) => !known.has(key(block)))
  return extra && `${key(extra)} ${extra.state} is not in the expected scene`
}

export function firstChangeDifference(expected: Result, actual: Result): Difference | undefined {
  const players = [...new Set([...Object.keys(expected.changes), ...Object.keys(actual.changes)])]
  return players
    .flatMap((player) => {
      const difference = differenceFor(expected.scene, expected.changes[player] ?? [], actual.changes[player] ?? [])
      if (!difference) return []
      return [players.length > 1 ? { ...difference, where: `${difference.where} seen by ${player}` } : difference]
    })
    .sort((a, b) => a.tick - b.tick)[0]
}

function differenceFor(scene: RunFile["scene"], expected: Change[], actual: Change[]): Difference | undefined {
  const key = (change: Change) => `${change.tick} ${formatPos(change.pos)} ${change.state}`
  const wanted = new Set(expected.map(key))
  const seen = new Set(actual.map(key))
  const first = [...expected.filter((change) => !seen.has(key(change))), ...actual.filter((change) => !wanted.has(key(change)))].sort(
    (a, b) => a.tick - b.tick || comparePos(a.pos, b.pos),
  )[0]
  if (!first) return undefined
  return {
    tick: first.tick,
    where: formatPos(first.pos),
    expected: stateAt(scene, expected, first),
    actual: stateAt(scene, actual, first),
  }
}

function stateAt(scene: RunFile["scene"], changes: Change[], { tick, pos }: Change): string {
  const here = changes.filter((change) => comparePos(change.pos, pos) === 0)
  const now = here.find((change) => change.tick === tick)
  if (now) return now.state
  const before = here.findLast((change) => change.tick < tick)?.state
  const next = here.find((change) => change.tick > tick)
  const still = before ?? scene.find((block) => comparePos(block.pos, pos) === 0)?.state ?? AIR
  return `no change, still ${still}${next ? ` (${next.state} at tick ${next.tick})` : ""}`
}

const FEWEST_ROWS = 8

/** Text by name, for example what became of every block. A difference then names the row, and the recorded result groups equal ones. */
export function isTable(value: unknown): value is Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const texts = Object.values(value)
  return texts.length >= FEWEST_ROWS && texts.every((text) => typeof text === "string")
}

export function firstCheckDifference(expected: Check[], actual: RunFile["checks"], lastTick: number): Difference | undefined {
  for (let index = 0; index < Math.max(expected.length, actual.length); index++) {
    const want = expected[index]
    const have = actual[index]
    if (want && have && want.name === have.name && isDeepStrictEqual(want.value, have.value)) continue
    const show = (check: Check | undefined) => {
      if (!check) return "no such check"
      return want?.name === have?.name ? check.value : `check "${check.name}" ${JSON.stringify(check.value)}`
    }
    const tick = have?.tick ?? lastTick
    const where = `check "${(want ?? have)!.name}"`
    if (want?.name === have?.name && isTable(want?.value) && isTable(have?.value)) {
      const [wanted, seen] = [want.value, have.value]
      const key = [...new Set([...Object.keys(wanted), ...Object.keys(seen)])].find((key) => !isDeepStrictEqual(wanted[key], seen[key]))!
      return { tick, where: `${where}, ${key}`, expected: wanted[key] ?? "nothing", actual: seen[key] ?? "nothing" }
    }
    return { tick, where, expected: show(want), actual: show(have) }
  }
  return undefined
}

/** What a player reads where a check has the keys of messages. The words come from the run, so nothing is recorded. */
export function inWords(observed: RunFile["observed"], keyed: unknown): string | undefined {
  if (typeof keyed !== "string") return undefined
  const messages = Object.values(observed).flat().filter((event) => event.kind === "message")
  const longestFirst = messages.toSorted((a, b) => (b.keys?.length ?? 0) - (a.keys?.length ?? 0))
  const words = longestFirst.reduce((text, message) => (message.keys ? text.replaceAll(message.keys, () => message.text) : text), keyed)
  return words === keyed ? undefined : words
}

/** Messages are compared apart from the blocks, because a server may be right about one and not about the other. */
export function firstMessageDifference(a: RunFile, b: RunFile): Difference | undefined {
  const players = [...new Set([...Object.keys(a.observed), ...Object.keys(b.observed)])]
  const messagesOf = (file: RunFile, player: string) => (file.observed[player] ?? []).filter((event) => event.kind === "message")
  const text = (message: Message | undefined, other: Message | undefined, tick: number) => {
    if (!message) return "no message"
    if (message.tick !== tick) return `no message ("${message.text}" at tick ${message.tick})`
    return message.tick === other?.tick && message.text === other.text ? message.keys : message.text
  }
  return players
    .flatMap((player): Difference[] => {
      const [left, right] = [messagesOf(a, player), messagesOf(b, player)]
      for (let index = 0; index < Math.max(left.length, right.length); index++) {
        const [one, other] = [left[index], right[index]]
        const hasSameKeys = one?.keys === other?.keys || one?.keys === undefined || other?.keys === undefined
        if (one?.tick === other?.tick && one?.text === other?.text && hasSameKeys) continue
        const tick = Math.min(one?.tick ?? Infinity, other?.tick ?? Infinity)
        return [{ tick, where: `message to ${player}`, expected: text(one, other, tick), actual: text(other, one, tick) }]
      }
      return []
    })
    .sort((one, other) => one.tick - other.tick)[0]
}
