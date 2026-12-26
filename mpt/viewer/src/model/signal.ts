import { blockName, parseBlock } from "@mpt/scene/block"
import { AIR, byPosition, SCENE_TICK, type Timeline } from "@mpt/scene/time"
import type { BlockState } from "../../../src/protocol.ts"

/** The states of one block over time, drawn like a line on a logic analyser. */
export interface Signal {
  key: string
  name: string
  /** The property that is drawn, or none when the block itself changes. */
  property?: string
  /** One line for each timeline that was passed in. */
  lines: Level[][]
}

/** The line stays at `level`, from 0 to 1, starting with this tick. */
export interface Level {
  tick: number
  level: number
  state: BlockState
}

const TELLING = ["powered", "lit", "power", "extended", "open", "triggered", "locked", "level"]

/** Every block that changes in at least one of the timelines, or is not the same in all of them. */
export function signals(timelines: readonly Timeline[]): Signal[] {
  const keys = new Set(timelines.flatMap((timeline) => [...timeline.history.keys()]))
  return [...keys]
    .flatMap((key) => {
      const lines = timelines.map((timeline) => steps(timeline, key))
      const states = lines.flat().map((step) => step.state)
      if (new Set(states).size < 2) return []
      const { property, levelOf } = scale(states)
      return {
        key,
        name: blockName(states.find((state) => state !== AIR)!),
        ...(property && { property }),
        lines: lines.map((line) => line.map((step) => ({ ...step, level: levelOf(step.state) }))),
      }
    })
    .sort((a, b) => firstChange(a) - firstChange(b) || byPosition(a.key, b.key))
}

/** Where two lines are not the same, as half-open ranges of ticks. */
export function mismatches(a: readonly Level[], b: readonly Level[], lastTick: number): [from: number, to: number][] {
  const ranges: [number, number][] = []
  const ticks = [...new Set([...a, ...b].map((step) => step.tick))].sort((x, y) => x - y)
  ticks.forEach((tick, index) => {
    const at = (line: readonly Level[]) => line.findLast((step) => step.tick <= tick)?.state
    if (at(a) === at(b)) return
    const end = ticks[index + 1] ?? lastTick + 1
    const previous = ranges.at(-1)
    if (previous?.[1] === tick) previous[1] = end
    else ranges.push([tick, end])
  })
  return ranges
}

function steps(timeline: Timeline, key: string): { tick: number; state: BlockState }[] {
  const states = timeline.history.get(key) ?? []
  const start = states[0]?.tick === SCENE_TICK ? [] : [{ tick: 0, state: AIR }]
  return [...start, ...states.map(({ tick, state }) => ({ tick: Math.max(tick, 0), state }))]
}

function scale(states: BlockState[]): { property?: string; levelOf: (state: BlockState) => number } {
  if (new Set(states.map(blockName)).size > 1) {
    if (states.includes(AIR)) return { levelOf: (state) => Number(state !== AIR) }
    return { levelOf: ranked([...new Set(states.map(blockName))], blockName) }
  }
  const valueOf = (property: string) => (state: BlockState) => parseBlock(state).props[property] ?? ""
  const valuesOf = (property: string) => [...new Set(states.map(valueOf(property)))]
  const varying = Object.keys(parseBlock(states[0]!).props).filter((property) => valuesOf(property).length > 1)
  const property = TELLING.find((name) => varying.includes(name)) ?? varying[0]
  if (!property) return { levelOf: () => 0 }
  const value = valueOf(property)
  const all = valuesOf(property)
  if (all.every((text) => text === "true" || text === "false")) return { property, levelOf: (state) => Number(value(state) === "true") }
  if (all.every((text) => /^\d+$/.test(text))) {
    const top = property === "power" ? 15 : Math.max(...all.map(Number))
    return { property, levelOf: (state) => Number(value(state)) / top }
  }
  return { property, levelOf: ranked(all, value) }
}

function ranked(values: string[], valueOf: (state: BlockState) => string): (state: BlockState) => number {
  return (state) => values.indexOf(valueOf(state)) / Math.max(values.length - 1, 1)
}

function firstChange(signal: Signal): number {
  return Math.min(...signal.lines.map((line) => line[1]?.tick ?? Infinity))
}
