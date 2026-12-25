import type { Outcome } from "../../../src/protocol.ts"
import { contrast } from "../model/block.ts"
import type { State } from "../model/catalog.ts"
import { h, svg } from "./dom.ts"

export const STATE_WORDS: Record<State, string> = {
  pass: "Pass",
  fail: "Fail",
  unsupported: "Unsupported",
  "setup-failed": "Setup failed",
  error: "Error",
  flaky: "Flaky",
  recorded: "Recorded",
  explored: "Explored",
  unconfirmed: "Not confirmed",
  running: "Running",
  queued: "Waiting",
  "not-run": "Not run",
}

/** What an outcome means, for people who see it for the first time. */
export const OUTCOME_HELP: Record<Outcome, string> = {
  pass: "The server behaved exactly like vanilla in this test.",
  fail: "The server behaved differently from vanilla.",
  unsupported: "The server cannot run this test. Not counted as a pass.",
  "setup-failed": "The scene could not be placed as written, so the test did not start.",
  error: "The run stopped with an error before it produced a result.",
  flaky: "Repeated runs gave different results.",
  recorded: "A reference run. Other servers are compared with it.",
  unconfirmed: "Matches a draft from a single run only. For a result that counts, record the test: mpt record --confirm",
  explored: "Run without an expected result, so nothing was compared.",
}

/** Each state has its own shape, so that nobody depends on the colour. */
const SHAPES: Record<State, string> = {
  pass: "M3 8.5 6.5 12 13 4.5",
  fail: "M4 4l8 8M12 4l-8 8",
  error: "M8 2.5v7M8 12.5v1",
  "setup-failed": "M2.5 13 8 3l5.5 10zM8 7v3",
  flaky: "M2 9.5c2-5 4-5 6-1.5s4 3.5 6-1.5",
  unsupported: "M3 8h10",
  recorded: "M8 4.5a3.5 3.5 0 1 0 .01 0zM8 7a1 1 0 1 0 .01 0z",
  explored: "M1.5 8S4 4 8 4s6.5 4 6.5 4S12 12 8 12 1.5 8 1.5 8zM8 7a1 1 0 1 0 .01 0z",
  unconfirmed: "M5.5 6a2.5 2.5 0 1 1 3.6 2.2C8.3 8.7 8 9 8 10M8 12.5v.5",
  running: "M8 2.5a5.5 5.5 0 1 1-5.5 5.5",
  queued: "M4 8h.01M8 8h.01M12 8h.01",
  "not-run": "M8 5a3 3 0 1 0 .01 0z",
}

/** Paler when it is from older code. */
export function stateMark(state: State, label: string = STATE_WORDS[state], isOld = false): SVGSVGElement {
  const words = isOld ? `${label}, with older code` : label
  return svg("svg", { class: `mark ${state}${isOld ? " old" : ""}`, viewBox: "0 0 16 16", role: "img", "aria-label": words },
    svg("title", {}, words), svg("path", { d: SHAPES[state] }))
}

const ICONS = {
  play: "M4 2.5v11l9-5.5z",
  pause: "M4 3h3v10H4zM9 3h3v10H9z",
  previous: "M10.5 3 5 8l5.5 5z",
  next: "M5.5 3 11 8l-5.5 5z",
  previousChange: "M13 3 7.5 8l5.5 5zM4 3h2v10H4z",
  nextChange: "M3 3l5.5 5L3 13zM10 3h2v10h-2z",
  stop: "M3.5 3.5h9v9h-9z",
  fullscreen: "M2 2h4.5v1.6H3.6v2.9H2zM9.5 2H14v4.5h-1.6V3.6H9.5zM2 9.5h1.6v2.9h2.9V14H2zM12.4 9.5H14V14H9.5v-1.6h2.9z",
  closer: "M7.2 3h1.6v4.2H13v1.6H8.8V13H7.2V8.8H3V7.2h4.2z",
  farther: "M3 7.2h10v1.6H3z",
  whole: "M2 3h1.6v10H2zM12.4 3H14v10h-1.6zM4.4 8 7 5.4v1.8h2V5.4L11.6 8 9 10.6V8.8H7v1.8z",
}

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  return svg("svg", { class: "icon", viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: ICONS[name] }))
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" })

export function ago(time: number): string {
  const seconds = Math.round((time - Date.now()) / 1000)
  if (seconds > -45) return "just now"
  if (seconds > -3600) return relative.format(Math.round(seconds / 60), "minute")
  if (seconds > -86_400) return relative.format(Math.round(seconds / 3600), "hour")
  return relative.format(Math.round(seconds / 86_400), "day")
}

const numbers = new Intl.NumberFormat("en")

export function count(amount: number, one: string, many = `${one}s`): string {
  return `${numbers.format(amount)} ${amount === 1 ? one : many}`
}

export function show(value: unknown): string {
  if (value === undefined) return "nothing"
  return typeof value === "string" ? value : JSON.stringify(value)
}

/** A long block state or list may go on in the next line after a comma, a bracket or an underscore, and not in the middle of a word. */
export const breakable = (text: string): (string | HTMLElement)[] => text.split(/(?<=[,[{:_])/).flatMap((part, index) => (index === 0 ? [part] : [h("wbr"), part]))

export function showDifference({ expected, actual }: { expected?: unknown; actual?: unknown }): { expected: string; actual: string } {
  if (typeof expected === "string" && typeof actual === "string") return contrast(expected, actual)
  return { expected: show(expected), actual: show(actual) }
}
