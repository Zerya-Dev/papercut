import type { Actions } from "../actions.ts"
import { type Catalog, catalog, codeOf, isOld, latestRun, stateOf, type TestNode } from "../model/catalog.ts"
import { BROKEN, countStates, kindOf } from "../model/list.ts"
import { type AppState, pageServers, type Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { type Disagreement, problems, summaryTable } from "./summary.ts"
import { ago } from "./words.ts"
import { plainReason } from "../model/steps.ts"

/** What the page shows while no test is open. */
export function overviewOf(store: Store, actions: Actions): HTMLElement {
  const view = h("section", { class: "overview", "aria-label": "All tests" })
  store.listen((state, changed) => {
    const isOpen = state.runId !== undefined || state.test !== undefined
    if (!isOpen && changed("runs", "tests", "job", "main", "others", "about", "test", "runId")) render(view, content(state, actions))
  })
  return view
}

function content(state: AppState, actions: Actions): Node[] {
  const { runs, tests, about } = state
  if (!runs) return []
  const all = catalog(tests, runs)
  const names = pageServers(state)
  if (names.length === 0 || !all.tests.some((test) => test.runs.length > 0)) {
    return [h("div", {}, h("h2", {}, "No runs yet"),
      h("p", {}, tests?.runner ? "Press Run all, or run tests in the terminal with mpt." : "Run a test with mpt in the terminal."),
      h("p", { class: "note" }, "Every run leaves a file in the .mpt folder. This page shows new ones at once, so you can leave it open."))]
  }
  const code = codeOf(about)
  const servers = names.flatMap((name) => {
    const own = all.tests.flatMap((test) => latestRun(test, name) ?? [])
    const last = Math.max(...own.map(({ modified }) => modified))
    const old = all.tests.filter((test) => isOld(test, name, null, code)).length
    // A run that did not reach the server does not know its version.
    const version = own.find(({ outcome }) => outcome !== "unsupported")?.engineVersion ?? ""
    return own.length > 0 ? [{ name, version, last: ago(last), old, amount: own.length }] : []
  })
  const [only] = servers
  const open = (key: string) => {
    const [, file, name] = JSON.parse(key) as [string, string, string]
    actions.openTest({ file, name })
  }
  return [
    // The filters beside it have the numbers of a single server already.
    names.length === 1
      ? h("p", { class: "note" }, only ? `${only.name} ${only.version}, last run ${only.last}.${only.old > 0 ? ` ${only.old} of ${only.amount} results are older than commit ${code!.hash}.` : ""}` : `No test has run on ${names[0]} yet.`)
      : h("div", { class: "scroll" }, summaryTable(servers.map(({ name, version, last, old, amount }) => ({
        name, notes: [version, last, old > 0 ? `${old === amount ? "All" : old} before ${code!.hash}` : ""], counts: countStates(all, name, state.job),
      })), ["Version", "Last run", "Older code"])),
    problems(`Fails on ${names.join(" or ")}`, "No test fails.", failing(all, names, state), names, open),
  ]
}

const failing = (all: Catalog, names: readonly string[], { job }: AppState): Disagreement[] =>
  all.tests.filter((test) => kindOf(test, names) === "failed").map((test) => ({ ...problemOf(test, names), states: names.map((name) => stateOf(test, name, job)) }))

function problemOf(test: TestNode, engines: readonly string[]): Omit<Disagreement, "states"> {
  const why = engines.flatMap((engine) => latestRun(test, engine) ?? []).filter((run) => BROKEN.includes(run.outcome) && run.reason)
    .map(({ engine, reason }) => (engines.length > 1 ? `${engine}: ` : "") + plainReason(reason!)).join("\n")
  return { key: test.key, name: test.name, ...(why && { why }) }
}
