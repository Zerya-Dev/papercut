import type { Source } from "../protocol.ts"
import { show } from "../judge.ts"
import { printable, printableLines } from "../printable.ts"
import type { Explained, Row } from "./difference.ts"
import type { Inside } from "./inside.ts"
import type { Answer } from "./why.ts"

const MOST_ROWS = 7
/** The other rows are for what came before. */
const MOST_ROWS_OF_THE_TICK = 3
const MOST_LINES = 7
const MOST_NAMES = 4

/** Short enough to read at once, about 40 lines, the most important first. */
export function textOf(answer: Answer): string {
  const { test, engine, outcome, reason, difference, inside } = answer
  const title = `${outcome}: ${printable(test.name)} (${test.file}) on ${engine}`
  const lines = [title]
  const also = answer.alsoNamed
  if (also.length) lines.push(`  the name fits ${also.length} more: ${shorten(also.map(({ name, outcome }) => `${printable(name)} (${outcome})`))}`)
  if (outcome === "pass") return printableLines(lines.join("\n"))
  if (answer.meaning) lines.push(`  ${answer.meaning}`)
  if (!difference || outcome === "flaky") lines.push(...(reason ?? "").split("\n").map((line) => `  ${line.trim()}`))
  if (answer.isDraft) lines.push("  compared with a draft from one run, not with a recorded result")
  if (difference) lines.push("", ...differenceLines(difference), ...rowLines(difference))
  if (answer.log) lines.push("", "the last output", ...answer.log.map((line) => `  ${line}`))
  if (inside) lines.push("", ...insideLines(inside, engine))
  if (difference) lines.push("", ...otherLines(answer))
  lines.push("", "next", ...answer.next.flatMap(({ what, command }) => [`  ${what}`, `  $ ${command}`]))
  return printableLines(lines.join("\n"))
}

const at = (source: Source | undefined): string => (source ? ` (${source.file}:${source.line})` : "")

function differenceLines({ tick, where, expected, got, reads, wrong, blocks, before, beside }: Explained): string[] {
  const more = blocks && blocks > 1 ? `, the first of ${blocks} blocks that differ in this tick` : ""
  return [
    `first difference: tick ${tick}, ${where}${more}`,
    `  expected  ${show(expected)}`,
    `  got       ${show(got)}`,
    ...(reads ? [`  reads     ${reads}`] : []),
    ...(wrong ? [`  so        ${wrong}`] : []),
    ...before.map(({ tick, text, source }) => `  after     ${text}, from tick ${tick + 1} on${at(source)}`),
    ...(beside.length ? [`  beside it ${beside.join(", ")}`] : []),
  ]
}

function rowLines({ rows, pos, tick }: Explained): string[] {
  if (rows.length === 0) return []
  const last = rows.filter((row) => row.tick === tick).slice(0, MOST_ROWS_OF_THE_TICK)
  const shown = [...rows.filter((row) => row.tick < tick).slice(last.length - MOST_ROWS), ...last]
  const cells = shown.map(({ tick, where, expected, got }: Row) => [
    String(tick),
    where,
    expected || "-",
    got === expected ? "the same" : got || "-",
  ])
  const table = [["tick", "block", "expected", "got"], ...cells]
  const widths = [0, 1, 2].map((column) => Math.max(...table.map((row) => row[column]!.length)))
  const left = rows.length - shown.length
  return [
    "",
    `changes ${pos ? "around it" : "before it"}${left ? `, ${shown.length} of ${rows.length}` : ""}`,
    ...table.map((row) => `  ${row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ")}`.trimEnd()),
  ]
}

function insideLines({ answers, more, notes }: Inside, engine: string): string[] {
  const lines = [`what ${engine} did there, from a recording of the same actions`]
  for (const { lines: found } of answers) {
    const shown = found.slice(-MOST_LINES)
    if (shown.length < found.length) lines.push(`  ${found.length - shown.length} earlier lines`)
    lines.push(...shown.map((line) => `  ${line}`))
  }
  lines.push(...notes.map((note) => `  note: ${note}`))
  const commands = [...answers.filter(({ lines: found }) => found.length > MOST_LINES).map(({ command }) => command), ...more]
  lines.push(...commands.map((command) => `  $ ${command}`))
  return lines
}

function otherLines({ others: { same, equallyWrong, different, outdated }, difference }: Answer): string[] {
  const equally = difference?.wrong ? `, and in ${equallyWrong} of them ${difference.wrong}` : ""
  const lines = same.length
    ? [`${same.length} more failing ${same.length === 1 ? "test starts" : "tests start"} with the same: ${difference!.kind}${equally}`, `  ${shorten(same.map(printable))}`]
    : [`no other failing test starts with the same: ${difference!.kind}`]
  if (different.length) lines.push(`  others start with ${shorten(different.map(([kind, tests]) => `${kind} (${tests})`))}`)
  if (outdated) lines.push(`  not counted: ${outdated} runs from before the last change`)
  return lines
}

function shorten(names: string[]): string {
  const shown = names.slice(0, MOST_NAMES).join("; ")
  return names.length > MOST_NAMES ? `${shown}; and ${names.length - MOST_NAMES} more` : shown
}
