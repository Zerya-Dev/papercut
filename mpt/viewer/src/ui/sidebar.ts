import type { Actions } from "../actions.ts"
import { type Catalog, catalog, codeOf, hasResult, isOld, latestRun, type State, stateOf, type TestNode } from "../model/catalog.ts"
import { countKinds, engineOf, enginesShown, families, type Filter, type Kind, KINDS, NO_FILTER, type Section, sections } from "../model/list.ts"
import { lastOf } from "../model/once.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { together, type TreeRow, treeView } from "./tree.ts"
import { ago, count, icon, STATE_WORDS, stateMark } from "./words.ts"

const ORDER: State[] = ["running", "queued", "fail", "error", "setup-failed", "flaky", "unconfirmed", "pass", "recorded", "explored", "unsupported", "not-run"]

const KIND_WORDS: Record<Kind, { name: string; state?: State }> = {
  failed: { name: "Failed", state: "fail" },
  changed: { name: "Changed" },
  passed: { name: "Passed", state: "pass" },
  other: { name: "Not compared", state: "explored" },
  "not-run": { name: "Not run", state: "not-run" },
  unsupported: { name: "Unsupported", state: "unsupported" },
}
const SECTION_NAMES: Record<Exclude<Section["kind"], "subject">, string> = { failed: "Failed", changed: "Changed", "in-scene": "Only in the scene", unsupported: "Unsupported", gone: "Removed or renamed" }

const listed = lastOf((all: Catalog, filter: Filter) => sections(all, filter))
const isNarrow = ({ text, kinds }: Filter) => text.trim() !== "" || kinds.size > 0

export interface Sidebar {
  element: HTMLElement
  focus(): void
  /** All tests of the list, in its order. */
  order(): TestNode[]
}

export function sidebar(store: Store, actions: Actions): Sidebar {
  const search = h("input", {
    type: "search",
    id: "search",
    placeholder: "Search tests, blocks, files",
    "aria-label": "Search tests",
    autocomplete: "off",
    spellcheck: "false",
    value: store.state.filter.text,
    onkeydown: (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== "ArrowDown") return
      event.preventDefault()
      tree.focus()
    },
    oninput: () => actions.setFilter({ text: search.value }),
  })
  const commit = h("span", { class: "commit" })
  const counts = h("div", { class: "filters", role: "group", "aria-label": "Show only" })
  const running = h("section", { class: "runner", "aria-label": "Run tests" })
  const none = h("div", { class: "panel", hidden: true })
  /** Rows that a person opened or closed, against what they do by themselves. */
  let turned = new Map<string, boolean>()
  let revealed: string | undefined
  const tree = treeView({
    open(key) {
      const [kind, file, name] = JSON.parse(key) as [string, string, string]
      if (kind === "run") actions.openRun(file)
      else actions.openTest({ file, name })
    },
    toggle(key, expanded) {
      turned.set(key, expanded)
      update()
    },
    run(key) {
      const { state } = store
      const all = catalog(state.tests, state.runs)
      const engine = engineOf(all, state.filter)
      const section = listed(all, state.filter).find(({ id }) => sectionKey(id) === key)
      const tests = section?.tests.filter((test) => test.listed).map(({ file, name }) => ({ file, name }))
      if (engine && tests?.length) actions.run({ engine, tests })
    },
  })

  const update = () => {
    const { state } = store
    const all = catalog(state.tests, state.runs)
    const shown = listed(all, state.filter)
    const rows = treeRows(all, shown, state, turned)
    const nothing = emptyTree(store, actions, all, rows, state)
    none.hidden = !nothing
    render(none, nothing)
    tree.element.hidden = Boolean(nothing)
    tree.show(state.filter.compare ? enginesShown(all, state.filter) : [], rows, currentRow(rows, shown, state))
  }

  store.listen((state, changed) => {
    if (changed("about")) render(commit, commitMark(state))
    if (!changed("runs", "tests", "job", "filter", "runId", "test", "about")) return
    const all = catalog(state.tests, state.runs)
    if (changed("filter")) {
      turned = new Map()
      revealed = undefined
      if (search.value !== state.filter.text) search.value = state.filter.text
    }
    if (changed("test", "filter") || (changed("runs", "tests") && all.tests.length > 0)) reveal(listed(all, state.filter), state)
    if (changed("runs", "tests", "filter")) render(counts, state.runs && kindChips(all, store, actions))
    if (changed("runs", "tests", "job", "filter")) render(running, runControls(all, state, actions))
    update()
  })

  /** The open test must be in sight, but a person may close its group afterwards. */
  function reveal(shown: readonly Section[], { test }: AppState) {
    if (!test) return void (revealed = undefined)
    const section = shown.find(({ tests }) => tests.some((each) => each.file === test.file && each.name === test.name))
    if (!section || revealed === JSON.stringify(test)) return
    revealed = JSON.stringify(test)
    turned.set(sectionKey(section.id), true)
    const family = families(section.tests).find((tests) => tests.some((each) => each.file === test.file && each.name === test.name))
    if (family && family.length > 1) turned.set(familyKey(section, family), true)
  }

  return {
    element: h("aside", {},
      h("header", { class: "side-bar" },
        h("h1", {}, "Minecraft Platform Test"), commit,
        h("button", { class: "quiet", title: "Keyboard shortcuts (?)", onclick: () => actions.help() }, "Keys")),
      h("div", { class: "tools" }, search, running, counts),
      none, tree.element),
    focus: tree.focus,
    order: () => listed(catalog(store.state.tests, store.state.runs), store.state.filter).flatMap(({ tests }) => families(tests).flat()),
  }
}

function commitMark({ about: { commit, runs } }: AppState): Node[] {
  if (!commit) return []
  return [
    h("code", { title: `The code is at ${commit.hash}${commit.isDirty ? ", with changes that are not committed" : ""}. Results from before it are paler.` }, commit.hash, commit.isDirty && h("b", { "aria-label": "with uncommitted changes" }, "*")),
    ...(runs ? [h("code", { class: "other", title: `The runs are beside other code, ${runs.hash}` }, `runs ${runs.hash}`)] : []),
  ]
}

function kindChips(all: Catalog, store: Store, actions: Actions): Node[] {
  const { filter } = store.state
  const amounts = countKinds(all, filter)
  return KINDS.filter((kind) => amounts.has(kind) || filter.kinds.has(kind)).map((kind) => {
    const { name, state } = KIND_WORDS[kind]
    const on = filter.kinds.has(kind)
    const toggle = () => {
      const kinds = new Set(store.state.filter.kinds)
      if (!kinds.delete(kind)) kinds.add(kind)
      actions.setFilter({ kinds })
    }
    const amount = amounts.get(kind) ?? 0
    return h("button", { class: "filter", "data-key": `chip ${kind}`, "aria-pressed": String(on), onclick: toggle },
      state && stateMark(state), name, " ", h("b", {}, amount))
  })
}

function runControls(all: Catalog, { tests, job, filter }: AppState, actions: Actions): Node[] {
  if (!tests) return []
  const engine = engineOf(all, filter)
  const home = all.engines[0]
  const isRunning = job?.status === "running"
  const canRun = tests.runner && engine !== undefined && tests.engines.includes(engine)
  const engines = h("select", { "aria-label": "Server", title: "The server that the list shows and runs", "data-key": "engine", onchange: () => actions.setFilter({ engine: engines.value === home ? undefined : engines.value }) },
    all.engines.map((name) => h("option", { value: name, selected: name === engine }, name)))
  const done = job?.tests.filter(({ state }) => state !== "queued" && state !== "running").length ?? 0
  const now = job?.tests.find(({ state }) => state === "running")
  return [
    h("div", { class: "row" },
      isRunning
        ? h("button", { "data-key": "run", "data-run": "stop", onclick: () => actions.stop() }, icon("stop"), "Stop")
        : tests.runner && h("button", { "data-key": "run", "data-run": engine, disabled: !canRun, onclick: () => engine && actions.run({ engine }) }, icon("play"), "Run all"),
      all.engines.length > 0 && h("span", {}, tests.runner ? "on" : "Results of"),
      all.engines.length > 0 && engines,
      engine !== home && h("button", { class: "quiet", "data-key": "home", onclick: () => actions.setFilter({ engine: undefined }) }, `Back to ${home}`),
      all.engines.length > 1 && h("button", { class: "compare", "data-key": "compare", "aria-pressed": String(filter.compare), title: "Show the results of every server side by side", onclick: () => actions.setFilter({ compare: !filter.compare }) }, "Compare")),
    !tests.runner && h("p", { class: "note" }, tests.error ? `The tests could not be listed: ${tests.error}` : "This viewer only shows finished runs. Start it with mpt view to run tests from here."),
    isRunning && h("progress", { max: Math.max(job.tests.length, 1), value: done, "aria-label": "Finished tests" }),
    isRunning && h("p", { class: "note one-line" }, `${done} of ${job.tests.length} on ${job.request.engine}: ${now?.name ?? job.log.at(-1) ?? "starting"}`),
    job?.status === "broken" && h("p", { class: "problem", role: "alert" }, `The last run broke: ${job.message}`),
    job?.status === "stopped" && h("p", { class: "note" }, `Stopped after ${count(job.tests.length, "test")}.`),
    job?.status === "done" && h("p", { class: "note" }, summary(job.request.engine, job.tests)),
  ].filter((node) => node instanceof Node)
}

function summary(engine: string, tests: { state: State }[]): string {
  const parts = ORDER.flatMap((state) => {
    const amount = tests.filter((test) => test.state === state).length
    return amount ? `${amount} ${STATE_WORDS[state].toLowerCase()}` : []
  })
  return `Finished on ${engine}: ${parts.join(", ") || "no tests"}.`
}

const keyOf = (...parts: string[]): string => JSON.stringify(parts)
const sectionKey = (id: string): string => keyOf("section", id)
const familyKey = ({ id }: Section, [first]: TestNode[]): string => keyOf("family", id, first!.file, first!.statement)

function treeRows(all: Catalog, shown: readonly Section[], state: AppState, turned: ReadonlyMap<string, boolean>): TreeRow[] {
  const { filter, job, tests } = state
  const code = codeOf(state.about)
  const engines = enginesShown(all, filter)
  const columns = filter.compare ? engines : []
  const engine = engineOf(all, filter)
  const canRun = tests?.runner && engine !== undefined && tests.engines.includes(engine) && job?.status !== "running"
  const statesOf = (inside: readonly TestNode[]) => {
    const states = inside.map((test) => engines.map((name) => stateOf(test, name, job)))
    const old = inside.map((test) => engines.map((name) => isOld(test, name, job, code)))
    const [state, ofColumns] = [together(states.flat()), columns.map((_, index) => together(states.map((each) => each[index]!)))]
    return {
      state,
      states: ofColumns,
      // A group is only as fresh as the oldest result that its mark stands for.
      isOld: states.some((each, test) => each.some((one, index) => one === state && old[test]![index])),
      areOld: ofColumns.map((one, index) => states.some((each, test) => each[index] === one && old[test]![index]!)),
    }
  }
  const row = (test: TestNode, level: number, name: string): TreeRow => {
    const runs = engines.flatMap((name) => latestRun(test, name) ?? [])
    const before = runs.find((run) => run.before !== undefined)?.before
    return {
      key: test.key, level, name, ...statesOf([test]),
      ...(before && { note: `was ${STATE_WORDS[before].toLowerCase()}` }),
      title: () => `${test.name}\n${test.file}\n${runs[0] ? `Last run ${ago(runs[0].modified)}` : "Not run yet"}${runs[0] && !hasResult(runs[0]) && runs[0].reason ? `\n${runs[0].reason}` : ""}`,
    }
  }
  const rows = shown.flatMap((section): TreeRow[] => {
    const { id, kind, subject, tests: inside } = section
    const key = sectionKey(id)
    const expanded = turned.get(key) ?? (kind === "failed" || kind === "changed" || (isNarrow(filter) && ((kind !== "unsupported" && kind !== "gone") || shown.length === 1)))
    const listedHere = inside.filter((test) => test.listed).length
    const top: TreeRow = {
      key, level: 0, name: subject ?? SECTION_NAMES[kind as keyof typeof SECTION_NAMES], note: String(inside.length), ...statesOf(inside), expanded,
      ...(canRun && listedHere > 0 && { run: `Run ${count(listedHere, "test")} on ${engine}` }),
    }
    if (!expanded) return [top]
    const label = ({ name, statement }: TestNode) => (subject === undefined ? name : statement)
    return [top, ...families(inside).flatMap((family): TreeRow[] => {
      const [first] = family as [TestNode]
      if (family.length === 1) return [row(first, 1, first.variant && subject !== undefined ? `${first.statement} (${first.variant})` : label(first))]
      const key = familyKey(section, family)
      const expanded = turned.get(key) ?? false
      const name = subject === undefined ? first.name.replace(/ *\([^()]*\)$/, "") : first.statement
      return [
        { key, level: 1, name, note: String(family.length), ...statesOf(family), expanded },
        ...(expanded ? family.map((test) => row(test, 2, test.variant!)) : []),
      ]
    })]
  })
  const broken = isNarrow(filter) ? [] : all.broken
  return [...broken.map(({ id }): TreeRow => ({ key: keyOf("run", id), level: 0, name: id, state: "error", states: [], title: `${id} cannot be read` })), ...rows]
}

/** The row of the open test, or the closed one that it is in. */
function currentRow(rows: readonly TreeRow[], shown: readonly Section[], { test, runId }: AppState): string | undefined {
  if (!test) return runId && keyOf("run", runId)
  const own = keyOf("test", test.file, test.name)
  if (rows.some(({ key }) => key === own)) return own
  const isIt = (each: TestNode) => each.key === own
  const section = shown.find(({ tests }) => tests.some(isIt))
  if (!section) return undefined
  const family = familyKey(section, families(section.tests).find((tests) => tests.some(isIt))!)
  return rows.some(({ key }) => key === family) ? family : sectionKey(section.id)
}

function emptyTree(store: Store, actions: Actions, all: Catalog, rows: readonly TreeRow[], { runs }: AppState): Node | undefined {
  if (!runs) return h("p", { class: "note" }, "Loading runs")
  if (rows.length > 0) return undefined
  if (all.tests.length === 0) return h("p", { class: "note" }, "No runs yet. They appear here as soon as a test finishes.")
  return h("p", { class: "note" }, "No test matches. ", h("button", { "data-key": "clear", onclick: () => actions.setFilter({ ...NO_FILTER, engine: store.state.filter.engine, compare: store.state.filter.compare }) }, "Clear the filter"))
}
