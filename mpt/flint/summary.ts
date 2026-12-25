import type { Outcome } from "../src/protocol.ts"
import type { Report } from "../src/execute.ts"
import { place } from "../src/reporter.ts"

export interface Result {
  path: string
  minecraft: string
  report: Report
}

const ORDER: Outcome[] = ["pass", "fail", "unsupported", "setup-failed", "error"]
const SHOWN_FAILURES = 30
const SHOWN_REASONS = 15

/** Short text for agents: failures one by one, everything else as counts. */
export function summary(results: Result[], engine: string, outdated: number, milliseconds: number): string {
  const lines: string[] = []
  const broken = results.filter(({ report }) => !["pass", "unsupported"].includes(report.outcome))
  for (const { path, report } of broken.slice(0, SHOWN_FAILURES)) {
    lines.push(`${report.outcome}: ${path}`, `  ${report.reason}`, `  run file  ${place(report.runFile)}`)
    if (report.log) lines.push(`  log       ${place(report.log)}`)
  }
  if (broken.length > SHOWN_FAILURES) lines.push(`${broken.length - SHOWN_FAILURES} more did not pass, name a part of the path to see them`)
  if (broken.length) lines.push("")

  const unsupported = results.filter(({ report }) => report.outcome === "unsupported")
  if (unsupported.length) {
    const reasons = [...Map.groupBy(unsupported, ({ report }) => kindOf(report.reason!))].sort(([, a], [, b]) => b.length - a.length)
    lines.push("unsupported because")
    for (const [reason, { length }] of reasons.slice(0, SHOWN_REASONS)) lines.push(`${String(length).padStart(5)}  ${reason}`)
    if (reasons.length > SHOWN_REASONS) lines.push(`       and ${reasons.length - SHOWN_REASONS} more reasons`)
    lines.push("")
  }

  const areas = Map.groupBy(results, ({ path }) => path.split("/")[0]!)
  if (areas.size > 1) {
    for (const [area, inside] of areas) lines.push(`${area.padEnd(16)}${counts(inside)}`)
    lines.push("")
  }
  const left = outdated ? `, ${outdated} outdated not run` : ""
  lines.push(`${counts(results)}${left}, Flint's tests on ${engine} in ${(milliseconds / 1000).toFixed(1)} s`)
  return lines.join("\n")
}

function counts(results: Result[]): string {
  return ORDER.map((outcome) => [outcome, results.filter(({ report }) => report.outcome === outcome).length] as const)
    .filter(([, count]) => count)
    .map(([outcome, count]) => `${count} ${outcome}`)
    .join(", ")
}

/** A refused command counts by its name and the answer, without the numbers and properties that differ from test to test. */
function kindOf(reason: string): string {
  const [, command, answer] = /^\/(\S+).* answered "(.*)"$/s.exec(reason) ?? []
  return command ? `/${command}: ${answer!.replace(/\[[a-z_]+=[^\]]*\]/g, "").replace(/-?\d+(?:\.\d+)?/g, "#")}` : reason
}
