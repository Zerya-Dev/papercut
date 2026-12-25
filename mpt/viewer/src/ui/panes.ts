import type { Actions } from "../actions.ts"
import { catalog, hasResult, latestRun, type Run, stateOf, type TestNode } from "../model/catalog.ts"
import { RECORDING } from "../model/servers.ts"
import { type AppState, pageServers, serverShown, type Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { isEmpty } from "../model/opened.ts"
import { resultLine } from "./notices.ts"
import type { SceneView } from "./scene.ts"
import { ago, STATE_WORDS, stateMark } from "./words.ts"

/** The open test on one server, or on two next to each other while the page compares. `instead` stands in the first one while there is no scene. */
export function panesOf(store: Store, actions: Actions, left: SceneView, right: SceneView, instead: HTMLElement): HTMLElement {
  const [first, second] = [h("header", {}), h("header", {})]
  const [ofFirst, ofSecond] = [h("div", { class: "result" }), h("div", { class: "result" })]
  const other = h("figure", { class: "pane tells" }, second, ofSecond, right.element)
  store.listen(({ opened, name, beside, live, tick }, changed) => {
    if (!changed("opened", "name", "beside", "live", "tick")) return
    render(ofFirst, opened && beside && name !== undefined && !live && !isEmpty(opened) ? resultLine(opened, tick, opened.lastTick, actions) : [])
    render(ofSecond, opened && beside ? resultLine(beside.opened, tick, opened.lastTick, actions) : [])
  })
  store.listen((state, changed) => {
    if (!changed("runs", "tests", "job", "runId", "test", "server", "main", "others", "live", "awaited", "opened", "beside", "isRecording")) return
    other.hidden = !state.opened || !state.beside
    const all = catalog(state.tests, state.runs)
    const test = state.test && all.find(state.test)
    if (!test) return void render(first)
    const names = pageServers(state)
    const shown = state.isRecording ? RECORDING : serverShown(state)
    render(first, ...caption(state, test, names, shown, "left", actions.showServer), earlier(state, test, actions))
    render(second, state.beside ? caption(state, test, names, state.beside.name, "right", actions.compareWith) : [])
  })
  return h("div", { class: "scenes" }, h("figure", { class: "pane tells" }, first, ofFirst, left.element, instead), other)
}

function caption({ job, opened, isRecording }: AppState, test: TestNode, servers: readonly string[], shown: string | undefined, side: "left" | "right", choose: (name: string) => void): Node[] {
  const optionOf = (name: string) => {
    const run = latestRun(test, name)
    const words = !run ? `${name}, not run yet` : hasResult(run) ? name : `${name}, cannot run this test`
    // Only the first scene has a place for a server without a run, and a button to start one.
    return h("option", { value: name, selected: name === shown, disabled: side === "right" && !(run && hasResult(run)) }, words)
  }
  const mark = stateMark(shown === undefined ? "not-run" : shown === RECORDING ? "recorded" : stateOf(test, shown, job))
  if (servers.length < 2) return [mark, h("span", {}, shown ?? "")]
  const names = shown === undefined || shown === RECORDING || servers.includes(shown) ? servers : [shown, ...servers]
  const hasRecording = isRecording || opened?.expected !== undefined
  const select = h("select", {
    "data-key": `server ${side}`, "aria-label": side === "left" ? "Server" : "Server beside it",
    onchange: () => choose(select.value),
  }, names.map(optionOf), hasRecording && h("option", { value: RECORDING, selected: shown === RECORDING, title: "What vanilla did when the test was recorded" }, RECORDING))
  return [mark, select]
}

function earlier({ runId, live, isRecording }: AppState, test: TestNode, actions: Actions): HTMLElement | false {
  const open: Run | undefined = test.runs.find(({ id }) => id === runId)
  const runs = test.runs.filter((run) => run.engine === open?.engine)
  if (!open || live || isRecording) return false
  if (runs.length < 2) return h("span", { class: "note" }, ago(open.modified))
  return h("select", { "aria-label": "Earlier runs", "data-key": "earlier", onchange: (event: Event) => actions.openRun((event.target as HTMLSelectElement).value) },
    runs.map((run) => h("option", { value: run.id, selected: run.id === open.id }, `${ago(run.modified)}, ${STATE_WORDS[run.outcome].toLowerCase()}`)))
}
