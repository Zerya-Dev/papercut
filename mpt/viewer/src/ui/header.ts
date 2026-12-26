import type { Actions } from "../actions.ts"
import { serverChoices } from "../model/choices.ts"
import { catalog, hasResult, latestRun, type TestNode } from "../model/catalog.ts"
import { type AppState, isBusy, needOf, pageServers, serverShown, serversToRun, type Store } from "../state.ts"
import { compareSwitch, runMenu } from "./controls.ts"
import { h, render } from "./dom.ts"
import { icon } from "./words.ts"
import { plainReason } from "../model/steps.ts"

/** Which test is open. The switch for comparing is for a phone, which has no room for the list beside it. */
export function testHeader(store: Store, actions: Actions): HTMLElement {
  const [name, run] = [h("div", { class: "contents" }), h("div", { class: "contents" })]
  const instead = h("p", { class: "instead note", hidden: true })
  store.listen((state, changed) => {
    if (!changed("runs", "tests", "job", "benchJob", "runId", "test", "server", "main", "others", "live", "awaited")) return
    const all = catalog(state.tests, state.runs)
    const test = state.test && all.find(state.test)
    const title = state.test?.name ?? state.runId
    render(name, title !== undefined && [backButton(() => actions.close()), h("h2", { title }, title)],
      state.test && h("p", { class: "place position one-line" }, test?.line ? `${state.test.file}:${test.line}` : state.test.file))
    render(run, runButton(state, actions))
    const [main] = pageServers(state)
    const reason = test && main !== undefined && !state.awaited && !state.server ? insteadOf(test, main, serverShown(state)) : undefined
    instead.hidden = reason === undefined
    instead.textContent = reason ?? ""
  })
  const more = runMenu(store, "Run this test", (state) => serverChoices(serversToRun(state)),
    ({ servers }) => store.state.test && actions.run(store.state.test, servers))
  return h("div", { class: "test-top" }, h("header", { class: "test-header" }, name, compareSwitch(store, actions), h("div", { class: "split" }, run, more)), instead)
}

/** Why another server is shown than the one that the list is about. */
function insteadOf(test: TestNode, main: string, shown: string | undefined): string | undefined {
  const own = latestRun(test, main)
  if (shown === undefined || shown === main || (own && hasResult(own))) return undefined
  if (!own) return `This is ${shown}. The test has not run on ${main} yet.`
  return `This is ${shown}. The test does not run on ${main}${own.reason ? `: ${plainReason(own.reason)}` : "."}`
}

/** Runs the open test, on every server that the page compares. */
export function runButton(state: AppState, actions: Actions): HTMLElement | false {
  const names = serversToRun(state)
  const [first] = names
  if (first === undefined || !state.test) return false
  const { test } = state
  const need = names.length === 1 ? needOf(state, first)?.text : names.join(", then ")
  const ran = catalog(state.tests, state.runs).find(test)
  const isAgain = names.length === 1 && ran && latestRun(ran, first)
  return h("button", { class: "main-action", "data-key": "run-test", "data-run": [test.file, test.name, ...names].join("\n"), disabled: isBusy(state), title: `Run this test on ${names.length === 1 ? first : "these servers"} (R)${need ? `\n${need}` : ""}`, onclick: () => actions.run(test, names) },
    icon("play"), isAgain ? "Run again" : names.length === 1 ? `Run on ${first}` : names.length === 2 ? "Run on both" : `Run on ${names.length} servers`)
}

export function backButton(back: () => void): HTMLElement {
  return h("button", { class: "back", "data-key": "back", "aria-label": "Back to the list", onclick: back }, icon("previous"))
}
