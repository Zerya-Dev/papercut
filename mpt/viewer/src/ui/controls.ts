import type { Actions } from "../actions.ts"
import { catalog } from "../model/catalog.ts"
import { type Choice, listChoices } from "../model/choices.ts"
import { inOrder, REFERENCE } from "../model/servers.ts"
import { type AppState, isBusy, isRunnable, needOf, pageServers, type Store } from "../state.ts"
import { stopButton } from "./bench.ts"
import { h, render } from "./dom.ts"
import { type Item, menu, onPress } from "./menu.ts"
import { icon } from "./words.ts"

const inTurn = (names: readonly string[]): string => names.join(", then ")
const enginesOf = ({ tests, runs }: AppState): string[] => inOrder(catalog(tests, runs).engines)

function itemOf(state: AppState, name: string, isOn: boolean): Item {
  const need = needOf(state, name)
  return { name, isOn, ...(need && need.state !== "ready" && { note: need.text, isProblem: need.state === "impossible" }) }
}

/** Switches the comparison for the whole page. The same button ends it. */
export function compareSwitch(store: Store, actions: Actions): HTMLElement {
  const list = menu("menuitemcheckbox", (name) => {
    const others = pageServers(store.state).slice(1)
    if (others.length === 0) list.close()
    actions.compare(others.includes(name) ? others.filter((each) => each !== name) : [...others, name])
  })
  const button = h("button", { "data-key": "compare" }, "Compare")
  const names = h("button", { class: "chooses one-line", "data-key": "others" })
  onPress(button, list, () => (pageServers(store.state).length > 1 ? actions.compare([]) : list.toggle(button)))
  onPress(names, list, () => list.toggle(names))
  list.openedBy(names)
  store.listen((state, changed) => {
    if (!changed("tests", "runs", "main", "others")) return
    const [main, ...others] = pageServers(state)
    button.disabled = enginesOf(state).length < 2
    button.setAttribute("aria-pressed", String(others.length > 0))
    button.title = others.length > 0 ? "Stop comparing (C)" : "Compare with another server (C)"
    names.hidden = others.length === 0
    names.title = "Choose what to compare with"
    names.textContent = others.join(", ")
    const engines = enginesOf(state).filter((name) => name !== main)
    const sorted = [...engines.filter((name) => name === REFERENCE), ...engines.filter((name) => name !== REFERENCE)]
    list.show(`Compare ${main} with`, sorted.map((name) => itemOf(state, name, others.includes(name))))
  })
  return h("div", { class: "compare" }, names, button, list.element)
}

/** Other ways to do what the button before it does. It is only there when there are some. */
export function runMenu(store: Store, title: string, choicesOf: (state: AppState) => Choice[], run: (choice: Choice) => void): HTMLElement {
  const list = menu("menuitem", (name) => {
    list.close()
    const choice = choicesOf(store.state).find((each) => each.name === name)
    if (choice) run(choice)
  })
  const button = h("button", { class: "chooses", "data-key": "run-more", title: "Choose what to run", "aria-label": "Choose what to run" })
  onPress(button, list, () => list.toggle(button))
  list.openedBy(button)
  store.listen((state, changed) => {
    if (!changed("runs", "tests", "job", "benchJob", "runId", "test", "server", "main", "others", "live", "awaited")) return
    const choices = isBusy(state) ? [] : choicesOf(state)
    button.hidden = choices.length === 0
    if (choices.length === 0 && list.element.isConnected && list.element.matches(":popover-open")) list.close()
    list.show(title, choices.map(({ name }) => ({ name, isOn: false })))
  })
  return h("div", { class: "contents" }, button, list.element)
}

/** Runs all tests, and says on which server the page is. */
export function runControls(store: Store, actions: Actions): HTMLElement {
  const run = h("div", { class: "contents" })
  const list = menu("menuitemradio", (name) => {
    list.close()
    actions.setMain(name)
  })
  const more = runMenu(store, "Run", (state) => listChoices(catalog(state.tests, state.runs), pageServers(state).filter((name) => isRunnable(state, name))),
    ({ servers, tests }) => actions.run(tests ? { tests } : {}, servers))
  const main = h("button", { class: "chooses one-line", "data-key": "main", title: "Choose the server" })
  onPress(main, list, () => list.toggle(main))
  list.openedBy(main)
  const notes = h("div", { class: "contents" })
  store.listen((state, changed) => {
    if (!changed("runs", "tests", "job", "benchJob", "main", "others")) return
    const servers = pageServers(state)
    const [first] = servers
    main.hidden = first === undefined
    main.textContent = first ?? ""
    list.show("Show and run tests on", enginesOf(state).map((name) => itemOf(state, name, name === first)))
    const { tests, job, benchJob } = state
    const canRun = servers.filter((name) => isRunnable(state, name))
    render(run, job?.status === "running"
      ? h("button", { "data-key": "run", "data-run": "stop", onclick: () => actions.stop() }, icon("stop"), "Stop")
      : tests?.runner && h("button", { "data-key": "run", "data-run": canRun.join("\n"), disabled: canRun.length === 0 || isBusy(state), title: `Run all tests on ${inTurn(canRun)}`, onclick: () => actions.run({}, canRun) }, icon("play"), "Run all"))
    const need = first === undefined ? undefined : needOf(state, first)
    render(notes,
      benchJob?.status === "running" && h("div", { class: "row" }, h("p", { class: "note" }, "A benchmark is running. Tests would disturb it, so they can run when it has ended."), stopButton(benchJob, actions)),
      need?.state === "impossible" && h("p", { class: "problem" }, need.text),
      tests && !tests.runner && h("p", { class: "note" }, tests.error ? `The tests could not be listed: ${tests.error}` : "This viewer only shows finished runs. Start it with mpt view to run tests from here."))
  })
  return h("section", { class: "runner", "aria-label": "Run tests" }, h("div", { class: "row" }, h("div", { class: "split" }, run, more), main, list.element, compareSwitch(store, actions)), notes)
}
