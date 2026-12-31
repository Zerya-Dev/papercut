import { relative } from "node:path"
import type { Reporter, TestCase, TestModule } from "vitest/node"
import type { Operation, Outcome, RunFile } from "./protocol.ts"
import type { Report } from "./execute.ts"
import type { Gaps } from "./gaps.ts"
import { show } from "./judge.ts"
import { printable, printableLines } from "./printable.ts"
import { resultOf } from "./result.ts"

const ORDER: Outcome[] = ["pass", "recorded", "explored", "unconfirmed", "fail", "flaky", "unsupported", "setup-failed", "error"]
const GREEN: Outcome[] = ["pass", "recorded", "explored"]
const SHOWN_WITH_SAME_REASON = 3

export interface Finished {
  file: string
  name: string
  report: Report
}

/** Short text for agents: only what is not green, then one line of counts. */
export class TextReporter implements Reporter {
  readonly finished: Finished[] = []
  /** Files that could not be loaded and errors outside of any test. */
  readonly problems: string[] = []
  readonly #started = Date.now()
  readonly #gaps: Gaps | undefined

  constructor(gaps?: Gaps) {
    this.#gaps = gaps
  }

  onTestCaseResult(test: TestCase): void {
    const report = test.meta().mpt
    const file = test.module.moduleId
    if (report) this.finished.push({ file, name: test.name, report })
    else if (test.result().state === "failed") {
      this.problems.push(`${place(file)} > ${printable(test.name)}: ${test.result().errors?.[0]?.message}`)
    }
  }

  onUserConsoleLog({ type, content }: { type: "stdout" | "stderr"; content: string }): void {
    process[type].write(content)
  }

  onTestRunEnd(modules: readonly TestModule[], errors: readonly { message?: string }[]): void {
    for (const module of modules) for (const error of module.errors()) this.problems.push(`${place(module.moduleId)}: ${error.message}`)
    for (const error of errors) this.problems.push(error.message ?? String(error))
    this.problems.push(...(this.#gaps?.problems(this.finished) ?? []))
  }

  get green(): boolean {
    return (
      this.problems.length === 0 &&
      this.finished.length > 0 &&
      this.finished.some(({ report }) => GREEN.includes(report.outcome)) &&
      this.finished.every((test) => GREEN.includes(test.report.outcome) || this.#gaps?.isKnown(test))
    )
  }

  get text(): string {
    const lines: string[] = []
    const reasons = new Map<string, number>()
    for (const test of this.finished.toSorted((a, b) => a.file.localeCompare(b.file))) {
      const { file, name, report } = test
      if ((report.outcome === "unsupported" && this.#gaps?.isKnown(test)) || ["pass", "recorded", "explored", "unconfirmed"].includes(report.outcome)) continue
      const reason = `${report.outcome} ${report.reason}`
      const count = (reasons.get(reason) ?? 0) + 1
      reasons.set(reason, count)
      if (count > SHOWN_WITH_SAME_REASON) continue
      lines.push(`${report.outcome}: ${printable(name)} (${place(file)})`, ...details(report), "")
    }
    for (const [reason, count] of reasons) {
      if (count > SHOWN_WITH_SAME_REASON) lines.push(`${count - SHOWN_WITH_SAME_REASON} more: ${reason}`, "")
    }
    if (this.finished.some(({ report }) => report.outcome === "unconfirmed")) {
      lines.push("unconfirmed is not a pass: the test matched a draft from a single run. To confirm it: mpt record --confirm", "")
    }
    const notes = new Set(this.finished.flatMap(({ report }) => report.notes ?? []))
    if (notes.size) lines.push(...[...notes].map((note) => `note: ${note}`), "")
    const known = this.finished.filter((test) => this.#gaps?.isKnown(test)).map(({ report }) => report.outcome)
    if (known.length > 0) {
      const count = (outcome: Outcome, what: string) => {
        const number = known.filter((other) => other === outcome).length
        return `${number} ${what} ${number === 1 ? "test" : "tests"}`
      }
      lines.push(`The engine's list of known gaps covers ${count("unsupported", "unsupported")} and ${count("fail", "failing")}. They do not count as passes.`, "")
    }
    for (const problem of this.problems) lines.push(`error: ${problem}`, "")
    lines.push(this.#summary())
    return printableLines(lines.join("\n"))
  }

  #summary(): string {
    if (this.finished.length === 0) return "no test ran"
    const engines = [...new Set(this.finished.map(({ report }) => report.engine))].join(" and ")
    const seconds = ((Date.now() - this.#started) / 1000).toFixed(1)
    return `${countOutcomes(this.finished.map(({ report }) => report.outcome))} on ${engines} in ${seconds} s`
  }
}

/** For example "5 pass, 1 fail". */
export function countOutcomes(outcomes: Outcome[]): string {
  const counts = ORDER.map((outcome) => [outcome, outcomes.filter((other) => other === outcome).length] as const)
  return counts.filter(([, count]) => count).map(([outcome, count]) => `${count} ${outcome}`).join(", ")
}

export function details(report: Report): string[] {
  // The reason of `flaky` lists several results, so one difference would mislead.
  const difference = report.outcome === "flaky" ? undefined : report.difference
  const lines = difference ? [] : [`  ${report.reason}`]
  if (difference) {
    lines.push(
      `  tick ${difference.tick}, ${difference.where}`,
      `  expected  ${show(difference.expected)}`,
      `  actual    ${show(difference.actual)}`,
    )
    if (difference.reads) lines.push(`  reads     ${difference.reads}`)
  }
  if (report.draft && difference) lines.push("  compared with a draft from one run, not with a confirmed result")
  lines.push(`  run file  ${place(report.runFile)}`)
  if (report.log) lines.push(`  log       ${place(report.log)}`)
  return lines
}

export function place(path: string): string {
  const short = relative(process.cwd(), path)
  return short.startsWith("..") ? path : short
}

const OPERATIONS_BEFORE = 5
const MOST_BLOCKS = 40

/** The scene and what led to a difference between two runs of it, for somebody who has only this text. */
export function describeCause(first: RunFile, second: RunFile, tick: number): string {
  const blocks = first.scene.map(({ pos, state }) => `  ${pos.join(" ")}  ${state}`)
  if (blocks.length > MOST_BLOCKS) blocks.splice(MOST_BLOCKS, Infinity, `  and ${blocks.length - MOST_BLOCKS} more blocks`)

  const operations = operationsOf(first).filter((operation) => operation.tick < tick).slice(-OPERATIONS_BEFORE)
  const from = operations[0]?.tick ?? 0
  const changes = [first, second].flatMap((file) => {
    const name = file.engineName ?? file.engine.engine
    return Object.entries(resultOf(file).changes).flatMap(([player, list]) => {
      const who = Object.keys(file.observed).length > 1 ? `${name}, ${player}` : name
      return list
        .filter((change) => change.tick > from && change.tick <= tick)
        .map(({ tick, pos, state }) => ({ tick, order: 0, text: `  ${who}: ${pos.join(" ")}  ${state}` }))
    })
  })
  return ["scene", ...blocks, "", "before the difference", ...byTick([...operations, ...changes])].join("\n")
}

interface Entry {
  tick: number
  order: number
  text: string
}

const operationsOf = (file: RunFile): Entry[] =>
  file.operations.map((operation) => ({ tick: operation.tick, order: 2, text: describeOperation(operation) }))

export function describeOperation(operation: Operation): string {
  if (operation.kind === "step") {
    const until = operation.until?.blocks.map(({ pos, state }) => `${pos.join(" ")} ${state}`).join(", ")
    return `step ${operation.ticks}${until ? ` until ${until}` : ""}`
  }
  if (operation.kind !== "act") {
    const { tick, kind, player = "server", ...values } = { player: undefined, ...operation }
    return [`${player}: ${kind}`, ...Object.values(values).flat()].join(" ")
  }
  const { kind, ...rest } = operation.action
  const values = Object.values(rest).map((value) => (Array.isArray(value) ? value.join(" ") : String(value)))
  return `${operation.player}: ${kind} ${values.join(", ")}`
}

function byTick(entries: Entry[]): string[] {
  let tick = -1
  return entries
    .toSorted((a, b) => a.tick - b.tick || a.order - b.order)
    .flatMap((entry) => [...(entry.tick === tick ? [] : [`tick ${(tick = entry.tick)}`]), `  ${entry.text}`])
}

/** A run as text: the scene, then what was done and what was seen, tick by tick. */
export function describeRun(file: RunFile): string {
  const lines = [`${printable(file.test.name)} (${file.test.file})`, `${file.engine.engine} ${file.engine.engineVersion}, Minecraft ${file.engine.minecraft}`]
  lines.push(file.reason ? `${file.outcome}: ${file.reason}` : file.outcome, ...(file.notes ?? []).map((note) => `note: ${note}`), "", "scene")
  lines.push(...file.scene.map(({ pos, state }) => `  ${pos.join(" ")}  ${state}`))

  const entries = operationsOf(file)
  for (const [player, events] of Object.entries(file.observed)) {
    for (const event of events) {
      const what = event.kind === "block" ? `${event.pos.join(" ")}  ${event.state}` : event.kind === "message" ? `message "${event.text}"` : `disconnect "${event.reason}"`
      entries.push({ tick: event.tick, order: 0, text: `  ${player} sees  ${what}` })
    }
  }
  for (const [player, probes] of Object.entries(file.probes ?? {})) {
    for (const { tick, kind, ...rest } of probes) {
      const values = Object.entries(rest).map(([key, value]) => `${key}=${Array.isArray(value) ? value.join(" ") : value}`)
      entries.push({ tick, order: 0, text: `  ${player} sees  ${kind} ${values.join(", ")}` })
    }
  }
  for (const { tick, name, value } of file.checks) entries.push({ tick, order: 1, text: `check "${name}" ${JSON.stringify(value)}` })

  for (const line of byTick(entries)) lines.push(...(line.startsWith("tick") ? ["", line] : [line]))
  return lines.join("\n")
}
