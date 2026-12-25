import type { BlockState, Operation, Pos, RunFile, Source } from "../protocol.ts"
import { add, AIR, comparePos, formatPos, parseState } from "../blocks.ts"
import { describeOperation } from "../reporter.ts"
import { type Change, resultOf } from "../result.ts"

const SIDES: [name: string, side: Pos][] = [
  ["below", [0, -1, 0]],
  ["above", [0, 1, 0]],
  ["north", [0, 0, -1]],
  ["south", [0, 0, 1]],
  ["west", [-1, 0, 0]],
  ["east", [1, 0, 0]],
]

/** With fewer earlier changes than this beside the block, the cause is probably further away. */
const ENOUGH_CHANGES = 3
const FURTHEST = 16

export interface Done {
  tick: number
  text: string
  source?: Source
}

/** One block in one tick. A side is empty when nothing changed there. */
export interface Row {
  tick: number
  where: string
  expected: string
  got: string
}

export interface Explained {
  tick: number
  where: string
  expected: unknown
  got: unknown
  /** `got` in the words of the game, if it holds keys of messages. */
  reads?: string
  /** Position in the scene, unless it is about a check or a player. */
  pos?: Pos
  /** What is wrong in a few words, for example "3 ticks late". */
  wrong?: string
  /** What tests with the same cause have in common, for example "redstone_lamp lit". */
  kind: string
  /** How many blocks differ in this tick, with this one. */
  blocks?: number
  /** The last action and the last step that began before the difference. */
  before: Done[]
  /** The blocks beside it right before this tick. */
  beside: string[]
  rows: Row[]
}

/** The first difference of a run, or nothing when it was not compared. */
export function explain(file: RunFile): Explained | undefined {
  const first = file.comparison?.first
  if (!first) return undefined
  const { tick, where } = first
  const base = { tick, where, expected: first.expected, got: first.actual, ...(first.reads && { reads: first.reads }), before: before(file, tick) }
  const [, position, player] = /^(-?\d+ -?\d+ -?\d+)(?: seen by (.+))?$/.exec(where) ?? []
  const pos = position?.split(" ").map(Number) as Pos | undefined
  const sides = sidesOf(file, player)
  if (!pos) return { ...base, kind: where, beside: [], rows: rowsOf(() => true) }

  const at = (changes: Change[], place: { pos: Pos; tick: number }) => stateAt(file, changes, place.pos, place.tick)
  const got = at(sides.got, { pos, tick })
  const judged = sides.isRecorded
    ? compareStates(sides, pos, tick, at(sides.expected, { pos, tick }), got)
    : { kind: kindOf(wanted(first.expected), got) }
  const within = (distance: number) => (change: Change) => distanceOf(pos, change.pos) <= distance
  const isEarlier = (change: { tick: number }) => change.tick < tick
  let distance = 1
  while (distance < FURTHEST && rowsOf(within(distance)).filter(isEarlier).length < ENOUGH_CHANGES) distance++
  const beside = SIDES.flatMap(([name, side]) => {
    const state = at(sides.got, { pos: add(pos, side), tick: tick - 1 })
    return state === AIR ? [] : [`${name} ${state}`]
  })
  const isWrong = (change: Change) => at(sides.expected, change) !== at(sides.got, change)
  return { ...base, pos, ...judged, beside, rows: rowsOf((change) => within(distance)(change) || (change.tick === tick && isWrong(change))) }

  function rowsOf(isWanted: (change: Change) => boolean): Row[] {
    const changes = [...sides.expected, ...sides.got].filter((change) => change.tick <= tick && isWanted(change))
    const places = new Map(changes.map((change) => [`${change.tick} ${formatPos(change.pos)}`, change]))
    const distanceTo = (change: Change) => (pos ? distanceOf(pos, change.pos) : 0)
    return [...places.values()]
      .sort((a, b) => a.tick - b.tick || distanceTo(a) - distanceTo(b) || comparePos(a.pos, b.pos))
      .map((change) => ({
        tick: change.tick,
        where: nameOf(change.pos, pos),
        expected: sides.isRecorded ? changeText(file, sides.expected, change) : "not recorded",
        got: changeText(file, sides.got, change),
      }))
  }
}

interface Sides {
  expected: Change[]
  got: Change[]
  /** A test with checks has no expected blocks. */
  isRecorded: boolean
}

function sidesOf(file: RunFile, named: string | undefined): Sides {
  const player = named ?? Object.keys(file.observed)[0] ?? ""
  const expected = file.comparison?.expected[player] as Change[] | undefined
  const isRecorded = expected !== undefined && !file.comparison?.expectedChecks
  return { expected: isRecorded ? expected : [], got: resultOf(file).changes[player] ?? [], isRecorded }
}

const distanceOf = (a: Pos, b: Pos): number => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])

function nameOf(pos: Pos, center: Pos | undefined): string {
  if (!center) return formatPos(pos)
  if (comparePos(pos, center) === 0) return `${formatPos(pos)} itself`
  const side = SIDES.find(([, side]) => comparePos(add(center, side), pos) === 0)
  return side ? `${formatPos(pos)} ${side[0]}` : formatPos(pos)
}

function stateAt(file: RunFile, changes: Change[], pos: Pos, tick: number): BlockState {
  const isHere = (block: { pos: Pos }) => comparePos(block.pos, pos) === 0
  return changes.findLast((change) => isHere(change) && change.tick <= tick)?.state ?? file.scene.find(isHere)?.state ?? AIR
}

/** Only what changed: "redstone_wire power 0 -> 15", or both states when the block is another one. */
function changeText(file: RunFile, changes: Change[], { tick, pos }: Change): string {
  const [old, state] = [stateAt(file, changes, pos, tick - 1), stateAt(file, changes, pos, tick)]
  if (old === state) return ""
  const [a, b] = [parseState(old), parseState(state)]
  if (a.name !== b.name) return `${old} -> ${state}`
  const changed = differing(old, state).map((name) => `${name} ${a.properties.get(name)} -> ${b.properties.get(name)}`)
  return `${b.name} ${changed.join(", ")}`
}

/** The properties that differ. One that only one state has differs too. */
function differing(a: BlockState, b: BlockState): string[] {
  const [left, right] = [parseState(a).properties, parseState(b).properties]
  return [...new Set([...left.keys(), ...right.keys()])].filter((name) => left.get(name) !== right.get(name))
}

function kindOf(expected: BlockState, got: BlockState): string {
  const [want, have] = [parseState(expected), parseState(got)]
  if (want.name !== have.name) return `${want.name} or ${have.name}`
  return `${want.name} ${differing(expected, got).join(" and ")}`
}

/** What a test waited for names only some properties. */
const wanted = (expected: unknown): BlockState => String(expected).replace(/ within \d+ ticks$/, "")

function compareStates({ expected, got }: Sides, pos: Pos, tick: number, want: BlockState, have: BlockState) {
  const isHere = (change: Change) => comparePos(change.pos, pos) === 0
  const key = (change: Change) => `${formatPos(change.pos)} ${change.state}`
  const inTick = (changes: Change[]) => new Set(changes.filter((change) => change.tick === tick).map(key))
  const blocks = new Set([...inTick(expected).symmetricDifference(inTick(got))].map((text) => text.split(" ").slice(0, 3).join(" "))).size
  const next = (changes: Change[], state: BlockState) => changes.find((change) => isHere(change) && change.tick > tick && change.state === state)
  const isExpected = expected.some((change) => isHere(change) && change.tick === tick)
  const happened = got.some((change) => isHere(change) && change.tick === tick)
  const kind = kindOf(want, have)
  if (isExpected && happened) return { kind, blocks, wrong: "it changes in the right tick, into the wrong state" }
  const later = isExpected ? next(got, want) : next(expected, have)
  const wait = later && ticks(later.tick - tick)
  if (isExpected) return { kind, blocks, wrong: wait ? `the change comes ${wait} late` : "the change does not come in this run" }
  return { kind, blocks, wrong: wait ? `the change comes ${wait} early` : "the change should not come at all" }
}

export const ticks = (count: number): string => `${count} ${count === 1 ? "tick" : "ticks"}`

function before(file: RunFile, tick: number): Done[] {
  const earlier = file.operations.filter((operation) => operation.tick < tick)
  const last = [earlier.findLast(({ kind }) => kind === "act"), earlier.findLast(({ kind }) => kind === "step")]
  return last
    .filter((operation) => operation !== undefined)
    .sort((a, b) => earlier.indexOf(a) - earlier.indexOf(b))
    .map((operation: Operation) => ({ tick: operation.tick, text: describeOperation(operation), ...(operation.source && { source: operation.source }) }))
}
