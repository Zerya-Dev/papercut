import type { Actions } from "../actions.ts"
import { catalog, hasResult, latestRun, type Run, stateOf, type TestNode } from "../model/catalog.ts"
import { engineOf } from "../model/list.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { ago, icon, STATE_WORDS, stateMark } from "./words.ts"

/** Which test is open, on which engine, and the ways to look at it. */
export function testHeader(store: Store, actions: Actions): HTMLElement {
  const header = h("header", { class: "test-header" })
  const instead = h("p", { class: "instead note", hidden: true })
  store.listen((state, changed) => {
    if (!changed("runs", "tests", "job", "runId", "test", "filter", "live")) return
    const all = catalog(state.tests, state.runs)
    const test = state.test && all.find(state.test)
    const engine = engineOf(all, state.filter)
    render(header, state.test ? content(state, all.engines, engine, test, actions) : state.runId && [backButton(() => actions.close()), h("h2", {}, state.runId)])
    const reason = test && engine !== undefined && !state.live ? insteadOf(test, engine, state.runId) : undefined
    instead.hidden = reason === undefined
    instead.textContent = reason ?? ""
  })
  return h("div", { class: "test-top" }, header, instead)
}

/** Why another server is shown than the one that the list is about. */
function insteadOf(test: TestNode, engine: string, runId: string | undefined): string | undefined {
  const own = latestRun(test, engine)
  const open = test.runs.find(({ id }) => id === runId)
  if (!own || !open || hasResult(own) || open.engine === engine) return undefined
  return `This is ${open.engine}. The test does not run on ${engine}${own.reason ? `: ${own.reason}` : "."}`
}

function content(state: AppState, engines: string[], engine: string | undefined, test: TestNode | undefined, actions: Actions): Node[] {
  const { runId, job } = state
  const ref = state.test!
  const open = test?.runs.find((run) => run.id === runId)
  const canRun = state.tests?.runner && test?.listed && engine !== undefined && state.tests.engines.includes(engine)
  return [
    backButton(() => actions.close()),
    h("h2", { title: ref.name }, ref.name),
    h("p", { class: "place position one-line" }, test?.line ? `${ref.file}:${test.line}` : ref.file),
    h("div", { class: "servers", role: "group", "aria-label": "Engine" }, test && engines.filter((name) => latestRun(test, name) || name === engine).map((name) => engineButton(test, name, open, state, actions))),
    open && !state.live && earlier(test!, open, actions),
    canRun && h("button", { class: "main-action", "data-key": "run-test", disabled: job?.status === "running", "data-engine": engine, title: `Run on ${engine} (R)`, onclick: () => actions.run({ engine, ...ref }) }, icon("play"), "Run"),
  ].filter((node) => node instanceof Node)
}

export function backButton(back: () => void): HTMLElement {
  return h("button", { class: "back", "data-key": "back", "aria-label": "Back to the tests", onclick: back }, icon("previous"))
}

function engineButton(test: TestNode, engine: string, open: Run | undefined, { job, live, opened }: AppState, actions: Actions): HTMLElement {
  const run = latestRun(test, engine)
  const state = stateOf(test, engine, job)
  const isPossible = run && hasResult(run)
  return h("button", {
    class: run && !isPossible ? "impossible" : undefined,
    "data-key": `engine ${engine}`,
    "data-run": run?.id,
    "aria-pressed": String((live ? opened?.run.engineName : open?.engine) === engine),
    disabled: !run,
    title: run && !isPossible ? `This test does not run on ${engine}` : `${engine}: ${STATE_WORDS[state].toLowerCase()}`,
    onclick: () => run && actions.openRun(run.id),
  }, stateMark(state), h("span", {}, engine))
}

function earlier(test: TestNode, open: Run, actions: Actions): HTMLElement | false {
  const runs = test.runs.filter((run) => run.engine === open.engine)
  if (runs.length < 2) return false
  return h("select", { "aria-label": "Earlier runs", "data-key": "earlier", onchange: (event: Event) => actions.openRun((event.target as HTMLSelectElement).value) },
    runs.map((run) => h("option", { value: run.id, selected: run.id === open.id }, `${ago(run.modified)}, ${STATE_WORDS[run.outcome].toLowerCase()}`)))
}
