import { existsSync, readFileSync, rmSync } from "node:fs"
import type { Hello, Pos, RunFile } from "./protocol.ts"
import { comparePos, formatPos, parsePos } from "./blocks.ts"
import type { Sample } from "./distribution.ts"
import { Failure } from "./failure.ts"
import { writeWhole } from "./files.ts"
import { type Change, hashOf, isTable, type Result, resultOf } from "./result.ts"

const HEADER = `# Recorded by "mpt record". Do not edit by hand.`
const DRAFT_HEADER = `# Drafts from a single run: not confirmed, not for git. To confirm them: mpt record --confirm`

export interface Expected extends Result {
  /** For example "vanilla 26.4.1". */
  source: string
  minecraft: string
}

export const expectedPath = (testFile: string): string => testFile.replace(/(\.test)?\.[cm]?tsx?$/, "") + ".expected"

/** Beside the results and never committed, so that one cannot be taken for the other. */
const draftPath = (testFile: string): string => expectedPath(testFile).replace(/expected$/, "draft")

export const readDrafts = (testFile: string): Map<string, Expected> => readExpected(draftPath(testFile))

export function saveDraft(testFile: string, name: string, run: RunFile): void {
  writeDrafts(testFile, readDrafts(testFile).set(name, toExpected(run.engine, resultOf(run))))
}

export function writeDrafts(testFile: string, drafts: Map<string, Expected>): void {
  if (drafts.size) writeWhole(draftPath(testFile), formatExpected(drafts, DRAFT_HEADER))
  else rmSync(draftPath(testFile), { force: true })
}

/** A larger scene of a test with checks or samples is kept as a hash: nobody reads it, and its test names every block anyway. */
const MOST_BLOCKS_KEPT = 100

export function toExpected(engine: Hello, result: Result): Expected {
  const isHashed = (result.checks.length > 0 || result.samples !== undefined) && result.scene.length > MOST_BLOCKS_KEPT
  return {
    source: `${engine.engine} ${engine.engineVersion}`,
    minecraft: engine.minecraft,
    scene: isHashed ? [] : result.scene.toSorted((a, b) => comparePos(a.pos, b.pos)),
    ...(isHashed && { sceneHash: hashOf(result.scene) }),
    changes: result.checks.length ? {} : result.changes,
    checks: result.checks,
    ...(result.samples && { samples: result.samples }),
  }
}

export function readExpected(path: string): Map<string, Expected> {
  return existsSync(path) ? parseExpected(readFileSync(path, "utf8"), path) : new Map()
}

export function writeExpected(path: string, expected: Map<string, Expected>): void {
  writeWhole(path, formatExpected(expected))
}

export function formatExpected(tests: Map<string, Expected>, header = HEADER): string {
  const lines = [header]
  for (const [name, { source, minecraft, scene, sceneHash, changes, checks, samples }] of tests) {
    lines.push("", `test ${name}`, `from ${source}, minecraft ${minecraft}`, sceneHash === undefined ? "scene" : `scene ${sceneHash}`)
    lines.push(...scene.map(({ pos, state }) => `  ${formatPos(pos)}  ${state}`))
    for (const [players, body] of groupPlayers(changes)) lines.push(`seen by ${players.join(", ")}`, ...body)
    if (checks.length) lines.push("checks", ...checks.flatMap(({ name, value }) => formatCheck(name, value)))
    if (samples) lines.push("samples", ...samples.map(({ name, values }) => `  ${JSON.stringify(name)}  ${values.join(" ")}`))
  }
  return `${lines.join("\n")}\n`
}

/** A table has a line for each text, with the names that have it. */
function formatCheck(name: string, value: unknown): string[] {
  if (!isTable(value) || Object.keys(value).some((key) => !key || /\s/.test(key))) return [`  ${JSON.stringify(name)}  ${JSON.stringify(value)}`]
  const byText = Map.groupBy(Object.entries(value), ([, text]) => text)
  const rows = [...byText].map(([text, entries]) => `    ${JSON.stringify(text)}  ${entries.map(([key]) => key).toSorted().join(" ")}`)
  return [`  ${JSON.stringify(name)}`, ...rows.toSorted()]
}

function groupPlayers(changes: Record<string, Change[]>): [string[], string[]][] {
  const groups = new Map<string, [string[], string[]]>()
  for (const [player, list] of Object.entries(changes)) {
    const body = list.map(({ tick, pos, state }) => `  tick ${tick}  ${formatPos(pos)}  ${state}`)
    const key = body.join("\n")
    if (groups.has(key)) groups.get(key)![0].push(player)
    else groups.set(key, [[player], body])
  }
  return [...groups.values()]
}

export function parseExpected(text: string, path = "expected"): Map<string, Expected> {
  const tests = new Map<string, Expected>()
  let test: Expected | undefined
  let take: ((line: string) => boolean) | undefined
  for (const [index, line] of text.split("\n").entries()) {
    if (line === "" || line.startsWith("#")) continue
    const bad = () => new Failure("error", `${path}:${index + 1}: cannot read "${line}", record it again`)
    const [, word, rest] = /^(test|from|scene|seen by|checks|samples)(?: (.*))?$/.exec(line) ?? []
    if (word === "test" && rest) {
      test = { source: "", minecraft: "", scene: [], changes: {}, checks: [] }
      tests.set(rest, test)
      take = undefined
      continue
    }
    if (!test) throw bad()
    const current = test
    if (word === "from") {
      const from = /^(.+), minecraft (\S+)$/.exec(rest ?? "")
      if (!from) throw bad()
      current.source = from[1]!
      current.minecraft = from[2]!
    } else if (word === "scene" && rest) {
      current.sceneHash = rest
      take = undefined
    } else if (word === "scene") {
      take = (line) => {
        const [, pos, state] = /^ {2}(\S+ \S+ \S+) {2}(\S+)$/.exec(line) ?? []
        if (!pos || !state) return false
        current.scene.push({ pos: parsePos(pos), state })
        return true
      }
    } else if (word === "seen by" && rest) {
      const players = rest.split(", ")
      for (const player of players) current.changes[player] = []
      take = (line) => {
        const [, tick, pos, state] = /^ {2}tick (\d+) {2}(\S+ \S+ \S+) {2}(\S+)$/.exec(line) ?? []
        if (!tick || !pos || !state) return false
        const change: Change = { tick: Number(tick), kind: "block", pos: parsePos(pos) as Pos, state }
        for (const player of players) current.changes[player]!.push(change)
        return true
      }
    } else if (word === "checks") {
      let table: Record<string, string> = {}
      take = (line) => {
        const [, text, keys] = /^ {4}("(?:[^"\\]|\\.)*") {2}(.+)$/.exec(line) ?? []
        if (text && keys) {
          for (const key of keys.split(" ")) table[key] = JSON.parse(text) as string
          return true
        }
        const [, name, value] = /^ {2}("(?:[^"\\]|\\.)*")(?: {2}(.+))?$/.exec(line) ?? []
        if (!name) return false
        if (!value) {
          current.checks.push({ name: JSON.parse(name) as string, value: (table = {}) })
          return true
        }
        current.checks.push({ name: JSON.parse(name) as string, value: JSON.parse(value) })
        return true
      }
    } else if (word === "samples") {
      const samples = (current.samples = [] as Sample[])
      take = (line) => {
        const [, name, values] = /^ {2}("(?:[^"\\]|\\.)*") {2}(-?[\d.]+(?: -?[\d.]+)*)$/.exec(line) ?? []
        if (!name || !values) return false
        samples.push({ name: JSON.parse(name) as string, values: values.split(" ").map(Number) })
        return true
      }
    } else if (!take?.(line)) throw bad()
  }
  return tests
}
