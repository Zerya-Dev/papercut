import type { Finished } from "./reporter.ts"

/** One line for each test and one column for each engine. */
export function matrix(finished: readonly Finished[]): string {
  const engines = [...new Set(finished.map(({ report }) => report.engine))]
  const rows = new Map<string, Map<string, string>>()
  for (const { name, report } of finished.toSorted((a, b) => a.file.localeCompare(b.file))) {
    const test = name.replace(` [${report.engine}]`, "")
    if (!rows.has(test)) rows.set(test, new Map())
    rows.get(test)!.set(report.engine, report.outcome)
  }
  const passed = engines.map((engine) => {
    const outcomes = [...rows.values()].map((row) => row.get(engine))
    return `${outcomes.filter((outcome) => outcome === "pass").length} of ${outcomes.length}`
  })
  const table = [
    ["", ...engines],
    ...[...rows].map(([test, row]) => [test, ...engines.map((engine) => row.get(engine) ?? "-")]),
    ["pass", ...passed],
  ]
  const widths = table[0]!.map((_, column) => Math.max(...table.map((row) => row[column]!.length)))
  return table.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()).join("\n")
}
