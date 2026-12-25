import type { Actions } from "../actions.ts"
import { type Catalog, catalog, codeOf, isOld, latestRun, stateOf, type TestNode } from "../model/catalog.ts"
import { BROKEN, countStates, engineOf, enginesShown, kindOf } from "../model/list.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { type Disagreement, disagreements, problems, summaryTable } from "./summary.ts"
import { ago } from "./words.ts"

/** What the page shows while no test is open. */
export function overviewOf(store: Store, actions: Actions): HTMLElement {
  const view = h("section", { class: "overview", "aria-label": "All tests" })
  store.listen((state, changed) => {
    const isOpen = state.runId !== undefined || state.test !== undefined
    if (!isOpen && changed("runs", "tests", "job", "filter", "about", "test", "runId")) render(view, content(state, actions))
  })
  return view
}

function content(state: AppState, actions: Actions): Node[] {
  const { runs, tests, filter, about } = state
  if (!runs) return []
  const all = catalog(tests, runs)
  const engine = engineOf(all, filter)
  if (engine === undefined || !all.tests.some((test) => test.runs.length > 0)) {
    return [h("div", {}, h("h2", {}, "No runs yet"),
      h("p", {}, tests?.runner ? "Press Run all, or run tests in the terminal with mpt." : "Run a test with mpt in the terminal."),
      h("p", { class: "note" }, "Every run leaves a file in the .mpt folder. This page shows new ones at once, so you can leave it open."))]
  }
  const names = enginesShown(all, filter)
  const rows = names.flatMap((name) => {
    const own = all.tests.flatMap((test) => latestRun(test, name) ?? [])
    const code = codeOf(about)
    const latest = own.sort((a, b) => b.modified - a.modified)[0]
    const old = all.tests.filter((test) => isOld(test, name, null, code)).length
    // A run that did not reach the server does not know its version.
    const version = own.find(({ outcome }) => outcome !== "unsupported")?.engineVersion
    return latest ? [{ name, notes: [version ?? "", ago(latest.modified), old > 0 ? `${old === own.length ? "All" : old} before ${code!.hash}` : ""], counts: countStates(all, name, state.job) }] : []
  })
  const open = (key: string) => {
    const [, file, name] = JSON.parse(key) as [string, string, string]
    actions.openTest({ file, name })
  }
  return [
    h("div", { class: "scroll" }, summaryTable(rows, ["Version", "Last run", "Older code"])),
    filter.compare
      ? disagreements(different(all, names, state), names, open)
      : problems(`Fails on ${engine}`, `No test fails on ${engine}.`, failing(all, engine), [engine], open),
  ]
}

function different(all: Catalog, engines: readonly string[], { job }: AppState): Disagreement[] {
  return all.tests.flatMap((test) => {
    const states = engines.map((engine) => stateOf(test, engine, job))
    const isPassed = states.includes("pass") || states.includes("recorded")
    return isPassed && states.some((state) => BROKEN.includes(state)) ? [{ ...problemOf(test, engines), states }] : []
  })
}

const failing = (all: Catalog, engine: string): Disagreement[] =>
  all.tests.filter((test) => kindOf(test, [engine]) === "failed").map((test) => ({ ...problemOf(test, [engine]), states: [latestRun(test, engine)!.outcome] }))

function problemOf(test: TestNode, engines: readonly string[]): Omit<Disagreement, "states"> {
  const why = engines.flatMap((engine) => latestRun(test, engine) ?? []).find((run) => BROKEN.includes(run.outcome) && run.reason)?.reason
  return { key: test.key, name: test.name, ...(why && { why }) }
}
