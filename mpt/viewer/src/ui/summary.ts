import type { State } from "../model/catalog.ts"
import { BROKEN } from "../model/list.ts"
import { h } from "./dom.ts"
import { count, stateMark } from "./words.ts"

export interface SummaryRow {
  name: string
  /** Short facts, for example the version. */
  notes: string[]
  counts: ReadonlyMap<State, number>
}

export interface Disagreement {
  key: string
  name: string
  /** One for each row of the summary. */
  states: State[]
  why?: string
}

const COLUMNS: [string, State, readonly State[]][] = [
  ["Passed", "pass", ["pass"]],
  ["Failed", "fail", BROKEN],
  ["Unsupported", "unsupported", ["unsupported"]],
  ["Not run", "not-run", ["not-run", "running", "queued"]],
]

/** Only where there is one: `mpt view` also shows drafts, recordings and scenes that a person played. */
const RARE: typeof COLUMNS = [
  ["Not confirmed", "unconfirmed", ["unconfirmed"]],
  ["Not compared", "recorded", ["recorded", "explored"]],
]

/** One row for each server. A pass is counted only out of the tests that gave a verdict. */
export function summaryTable(rows: readonly SummaryRow[], extra: string[] = []): HTMLElement {
  const columns = [...COLUMNS, ...RARE.filter(([, , states]) => rows.some(({ counts }) => states.some((state) => counts.has(state))))]
  return h("table", { class: "summary" },
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Server"), columns.map(([name]) => h("th", { scope: "col", class: "number" }, name)), extra.map((name) => h("th", { scope: "col", class: "fact" }, name)))),
    h("tbody", {}, rows.map(({ name, notes, counts }) => h("tr", {},
      h("th", { scope: "row" }, name),
      columns.map(([, state, states]) => {
        const amount = states.reduce((sum, each) => sum + (counts.get(each) ?? 0), 0)
        return h("td", { class: `number ${amount > 0 ? state : "none"}` }, amount.toLocaleString("en"))
      }),
      notes.map((note) => h("td", { class: "fact" }, note))))))
}

const MOST = 200

export function disagreements(tests: readonly Disagreement[], names: readonly string[], open: (key: string) => void): HTMLElement {
  return problems("Servers disagree", "Every test has the same verdict on every server that could run it.", tests, names, open)
}

export function problems(title: string, none: string, tests: readonly Disagreement[], names: readonly string[], open: (key: string) => void): HTMLElement {
  return h("section", { class: "disagreements" },
    h("h2", {}, title, h("span", { class: "note" }, ` ${count(tests.length, "test")}`)),
    tests.length === 0 && h("p", { class: "note" }, none),
    h("ul", {}, tests.slice(0, MOST).map(({ key, name, states, why }) => h("li", {}, h("button", { class: "disagree", "data-key": `disagree ${key}`, onclick: () => open(key) },
      h("span", { class: "name" }, name),
      h("span", { class: "verdicts" }, states.map((state, index) => (!BROKEN.includes(state) ? false : h("span", { class: `verdict-of ${state}` }, stateMark(state), names[index])))),
      why !== undefined && h("span", { class: "why" }, why))))))
}
