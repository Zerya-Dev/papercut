import type { RunFile } from "../../../src/protocol.ts"
import type { Actions } from "../actions.ts"
import { catalog, latestRun, type Run } from "../model/catalog.ts"
import { type Opened, openRun } from "../model/opened.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { ago, OUTCOME_HELP, show, showDifference, STATE_WORDS, stateMark } from "./words.ts"

/** The newest run of the open test on every server that has one, also on those that are off. */
export function serversView(store: Store, actions: Actions, load: (run: Run) => Promise<RunFile | undefined>): HTMLElement {
  const view = h("div", { class: "servers-view" })
  let shown = 0
  const update = async (state: AppState) => {
    const all = catalog(state.tests, state.runs)
    const test = state.test && all.find(state.test)
    const turn = ++shown
    const runs = await Promise.all(all.engines.map(async (engine) => {
      const run = test && latestRun(test, engine)
      const file = run && await load(run)
      return run && file ? [{ run, opened: openRun(run.id, file) }] : []
    }))
    if (turn !== shown) return
    const columns = runs.flat()
    render(view, columns.length === 0 ? h("p", { class: "note" }, "This test has no run yet.") : table(columns, actions))
  }
  store.listen((state, changed) => {
    if (state.view === "servers" && changed("view", "test", "runs", "tests")) void update(state)
  })
  return view
}

interface Column {
  run: Run
  opened: Opened
}

function table(columns: Column[], actions: Actions): HTMLElement {
  const row = (name: string, cell: (column: Column) => (Node | string | false | undefined)[]) =>
    h("tr", {}, h("th", { scope: "row" }, name), columns.map((column) => h("td", {}, cell(column))))
  const checks = [...new Set(columns.flatMap(({ opened }) => opened.run.checks.map((check) => check.name)))]
  return h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, h("td", {}), columns.map(({ run }) => h("th", { scope: "col" }, h("button", { "data-key": `show ${run.engine}`, title: `Show the scene on ${run.engine}`, onclick: () => actions.showServer(run.engine) }, run.engine))))),
    h("tbody", {},
      row("Result", ({ run }) => [stateMark(run.outcome), " ", h("span", { title: OUTCOME_HELP[run.outcome] }, STATE_WORDS[run.outcome])]),
      columns.some(({ run, opened }) => opened.difference || run.reason) && row("First difference", ({ run, opened: { difference } }) => difference
        ? [
          h("p", {}, `Tick ${difference.tick}, ${difference.where}`),
          h("p", {}, "recorded ", h("code", {}, showDifference(difference).expected)),
          h("p", {}, "here ", h("code", {}, showDifference(difference).actual)),
          difference.reads && h("p", {}, `which reads: ${difference.reads}`),
        ]
        : [run.reason ?? ""]),
      checks.map((name) => row(name, ({ opened }) => [h("code", {}, show(opened.run.checks.find((check) => check.name === name)?.value))])),
      row("Ticks", ({ opened }) => [String(opened.lastTick)]),
      row("Version", ({ run }) => [`${run.engineVersion}, Minecraft ${run.minecraft}`]),
      row("Ran", ({ run }) => [ago(run.modified)]))))
}
