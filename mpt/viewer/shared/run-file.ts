import type { Outcome, RunFile } from "../../src/protocol.ts"
import type { RunSummary } from "./api.ts"

export const OUTCOMES: readonly Outcome[] = ["pass", "fail", "unsupported", "setup-failed", "error", "flaky", "recorded", "explored", "unconfirmed"]

export class BrokenRunFile extends Error {}

/** JSON of something else, for example of a server that ran in the same folder. */
export class NotARunFile extends Error {}

/** Checks everything the viewer relies on, so that the rest of the code can trust the types. */
export function parseRunFile(text: string): RunFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (error) {
    throw new BrokenRunFile(text.trim() === "" ? "The file is empty." : `This is not valid JSON: ${(error as Error).message}`)
  }
  if (typeof data !== "object" || data === null || !("format" in data)) throw new NotARunFile("no format")
  const file = object(data, "the file")
  if (file.format !== 1) {
    throw new BrokenRunFile(`This viewer reads run files with "format": 1, and this one has ${JSON.stringify(file.format)}.`)
  }
  const test = object(file.test, "test")
  string(test.file, "test.file")
  string(test.name, "test.name")
  const engine = object(file.engine, "engine")
  for (const key of ["engine", "engineVersion", "minecraft"]) string(engine[key], `engine.${key}`)
  if (file.engineName !== undefined) string(file.engineName, "engineName")
  if (!OUTCOMES.includes(file.outcome as Outcome)) throw wrong("outcome", `one of ${OUTCOMES.join(", ")}`, file.outcome)
  position(file.origin, "origin")
  number(file.lastTick, "lastTick")
  list(file.scene, "scene", (block, at) => {
    const { pos, state } = object(block, at)
    position(pos, `${at}.pos`)
    string(state, `${at}.state`)
  })
  list(file.operations, "operations", (operation, at) => {
    const { tick, kind, action } = object(operation, at)
    number(tick, `${at}.tick`)
    string(kind, `${at}.kind`)
    if (kind === "act") string(object(action, `${at}.action`).kind, `${at}.action.kind`)
  })
  list(file.checks, "checks", (check, at) => {
    const { tick, name } = object(check, at)
    number(tick, `${at}.tick`)
    string(name, `${at}.name`)
  })
  observed(file.observed, "observed")
  if (file.probes !== undefined) observed(file.probes, "probes")
  if (file.comparison !== undefined) {
    const { first, expected } = object(file.comparison, "comparison")
    observed(expected, "comparison.expected")
    if (first !== undefined) {
      const { tick, where } = object(first, "comparison.first")
      number(tick, "comparison.first.tick")
      string(where, "comparison.first.where")
    }
  }
  return data as RunFile
}

export function summarize(run: RunFile): RunSummary {
  const first = run.comparison?.first
  return {
    file: run.test.file,
    name: run.test.name,
    engine: run.engineName ?? run.engine.engine,
    engineVersion: run.engine.engineVersion,
    minecraft: run.engine.minecraft,
    outcome: run.outcome,
    ...(run.reason && { reason: run.reason }),
    ...(first && { difference: { tick: first.tick, where: first.where } }),
    lastTick: run.lastTick,
    changes: Object.values(run.observed).flat().filter((event) => event.kind === "block").length,
    blocks: blocksIn(run),
    ...(run.date && { date: Date.parse(run.date) }),
  }
}

function blocksIn({ scene, observed }: RunFile): string[] {
  const names = new Set(scene.map(({ state }) => nameOf(state)))
  for (const events of Object.values(observed)) for (const event of events) if (event.kind === "block") names.add(nameOf(event.state))
  names.delete("air")
  return [...names]
}

const nameOf = (state: string): string => state.split("[", 1)[0]!

function observed(value: unknown, at: string) {
  for (const [player, events] of Object.entries(object(value, at))) {
    list(events, `${at}.${player}`, (event, where) => {
      const { tick, kind, pos, state } = object(event, where)
      number(tick, `${where}.tick`)
      string(kind, `${where}.kind`)
      if (kind === "block") {
        position(pos, `${where}.pos`)
        string(state, `${where}.state`)
      }
    })
  }
}

function object(value: unknown, at: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw wrong(at, "an object", value)
  return value as Record<string, unknown>
}

function list(value: unknown, at: string, each: (item: unknown, at: string) => void) {
  if (!Array.isArray(value)) throw wrong(at, "a list", value)
  value.forEach((item, index) => each(item, `${at}[${index}]`))
}

function string(value: unknown, at: string) {
  if (typeof value !== "string") throw wrong(at, "text", value)
}

function number(value: unknown, at: string) {
  if (typeof value !== "number") throw wrong(at, "a number", value)
}

function position(value: unknown, at: string) {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isInteger)) {
    throw wrong(at, "three whole numbers", value)
  }
}

function wrong(at: string, wanted: string, value: unknown) {
  const got = value === undefined ? "missing" : JSON.stringify(value).slice(0, 60)
  return new BrokenRunFile(value === undefined ? `"${at}" is missing. It must be ${wanted}.` : `"${at}" must be ${wanted}, and it is ${got}.`)
}
