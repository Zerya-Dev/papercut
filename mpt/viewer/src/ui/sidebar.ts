import logo from "../logo.svg?raw"
import type { Actions } from "../actions.ts"
import { type Catalog, catalog, codeOf, isOld, latestRun, type State, stateOf, type TestNode } from "../model/catalog.ts"
import { BROKEN, countKinds, families, type Filter, type Kind, KINDS, NO_FILTER, type Section, sections } from "../model/list.ts"
import { lastOf } from "../model/once.ts"
import { serversOn } from "../model/servers.ts"
import { type AppState, isBusy, isRunnable, pageServers, type Store } from "../state.ts"
import { runControls } from "./controls.ts"
import { h, render } from "./dom.ts"
import { jobStatus } from "./job.ts"
import { together, type TreeRow, treeView } from "./tree.ts"
import { ago, count, STATE_WORDS, stateMark } from "./words.ts"
import { plainReason } from "../model/steps.ts"

const KIND_WORDS: Record<Kind, { name: string; state?: State }> = {
  failed: { name: "Failed", state: "fail" },
  changed: { name: "Changed" },
  passed: { name: "Passed", state: "pass" },
  other: { name: "Not compared", state: "explored" },
  "not-run": { name: "Not run", state: "not-run" },
  unsupported: { name: "Unsupported", state: "unsupported" },
}
const SECTION_NAMES: Record<Exclude<Section["kind"], "subject">, string> = { failed: "Failed", changed: "Changed", "in-scene": "Only in the scene", unsupported: "Unsupported", gone: "Removed or renamed" }

const listed = lastOf((all: Catalog, filter: Filter, main: AppState["main"], others: AppState["others"]) => sections(all, filter, serversOn(all.engines, main, others)))
const isNarrow = ({ text, kinds, result }: Filter) => text.trim() !== "" || kinds.size > 0 || result !== undefined

export interface Sidebar {
  element: HTMLElement
  focus(): void
  /** All tests of the list, in its order. */
  order(): TestNode[]
}

/** `benches` takes the place of the tests when a person switches to them. */
export function sidebar(store: Store, actions: Actions, benches: HTMLElement): Sidebar {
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
  const chunks = h("a", { class: "to-page", href: "/terrain.html", title: "Generated chunks side by side" }, "Chunks")
  const commit = h("span", { class: "commit" })
  const counts = h("div", { class: "filters", role: "group", "aria-label": "Show only" })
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
      const shown = listed(all, state.filter, state.main, state.others)
      const family = shown.flatMap((section) => families(section.tests).filter((tests) => familyKey(section, tests) === key))[0]
      const inside = family ?? shown.find(({ id }) => sectionKey(id) === key)?.tests ?? []
      const tests = inside.filter((test) => test.listed).map(({ file, name }) => ({ file, name }))
      const [first] = tests
      if (!first) return
      if (family && !state.test) actions.openTest(first)
      actions.run({ tests }, pageServers(state).filter((name) => isRunnable(state, name)))
    },
  }, { withSum: false })

  const update = () => {
    const { state } = store
    const all = catalog(state.tests, state.runs)
    const shown = listed(all, state.filter, state.main, state.others)
    const rows = treeRows(all, shown, state, turned)
    const nothing = emptyTree(actions, all, rows, state)
    none.hidden = !nothing
    render(none, nothing)
    tree.element.hidden = Boolean(nothing)
    const on = pageServers(state)
    tree.show(on.length > 1 ? on : [], rows, currentRow(rows, shown, state))
  }

  store.listen((state, changed) => {
    chunks.hidden = !state.hasChunks
    if (changed("about")) render(commit, commitMark(state))
    if (!changed("runs", "tests", "job", "benchJob", "filter", "main", "others", "runId", "test", "about")) return
    const all = catalog(state.tests, state.runs)
    if (changed("filter")) {
      turned = new Map()
      revealed = undefined
      if (search.value !== state.filter.text) search.value = state.filter.text
    }
    if (changed("test", "filter", "main", "others") || (changed("runs", "tests") && all.tests.length > 0)) reveal(listed(all, state.filter, state.main, state.others), state)
    if (changed("runs", "tests", "filter", "main", "others")) render(counts, state.runs && kindChips(all, store, actions))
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

  const parts = [[false, "Tests"], [true, "Benchmarks"]] as const
  const switcher = h("nav", { class: "tab-bar page-tabs", role: "tablist", "aria-label": "What the page shows" },
    parts.map(([isBench, name]) => h("button", { role: "tab", "data-key": name, onclick: () => actions.showBenches(isBench) }, name)))
  const tools = h("div", { class: "tools" }, search, runControls(store, actions), jobStatus(store, actions), counts)
  const tests = h("div", { class: "tests-side" }, tools, none, tree.element)
  store.listen(({ isBench }, changed) => {
    if (!changed("isBench")) return
    parts.forEach(([value], index) => switcher.children[index]!.setAttribute("aria-selected", String(value === isBench)))
    tests.hidden = isBench
    benches.hidden = !isBench
  })

  const title = h("h1", { class: "logo" })
  title.innerHTML = logo

  return {
    element: h("aside", {},
      h("header", { class: "side-bar" },
        title, commit, chunks,
        h("button", { class: "help", "aria-label": "Keyboard shortcuts", title: "Keyboard shortcuts (?)", onclick: () => actions.help() }, "?")),
      switcher, tests, benches),
    focus: tree.focus,
    order: () => listed(catalog(store.state.tests, store.state.runs), store.state.filter, store.state.main, store.state.others).flatMap(({ tests }) => families(tests).flat()),
  }
}

/** Only when the results are from other code. */
const commitMark = ({ about: { runs } }: AppState): Node | false =>
  runs !== undefined && h("span", { class: "other", title: `The runs are beside other code, commit ${runs.hash}` }, "Runs of other code")

function kindChips(all: Catalog, store: Store, actions: Actions): Node[] {
  const { filter } = store.state
  const amounts = countKinds(all, pageServers(store.state))
  const { result } = filter
  const only = result && h("button", { class: "filter", "data-key": "chip result", "aria-pressed": "true", title: "Show all tests again", onclick: () => actions.setFilter({ result: undefined }) },
    stateMark(result.state), `${STATE_WORDS[result.state]} on ${result.server}`)
  const chips = KINDS.filter((kind) => amounts.has(kind) || filter.kinds.has(kind)).map((kind) => {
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
  return only ? [only, ...chips] : chips
}

const MOST_REASON = 300

/** What a test did on a server, and why when it did not pass. */
function resultIn(test: TestNode, server: string, job: AppState["job"]): string {
  const state = stateOf(test, server, job)
  const run = latestRun(test, server)
  const reason = run?.outcome === state && run.reason !== undefined ? plainReason(run.reason) : undefined
  return `${server}: ${STATE_WORDS[state]}${reason === undefined ? "" : `, ${reason.length > MOST_REASON ? `${reason.slice(0, MOST_REASON)}…` : reason}`}`
}

const amountsOf = (states: readonly State[]): string =>
  [...Map.groupBy(states, (state) => state)].sort(([a], [b]) => Number(BROKEN.includes(b)) - Number(BROKEN.includes(a)))
    .map(([state, all]) => `${all.length} ${STATE_WORDS[state].toLowerCase()}`).join(", ")

const keyOf = (...parts: string[]): string => JSON.stringify(parts)
const sectionKey = (id: string): string => keyOf("section", id)
const familyKey = ({ id }: Section, [first]: TestNode[]): string => keyOf("family", id, first!.file, first!.statement)

function treeRows(all: Catalog, shown: readonly Section[], state: AppState, turned: ReadonlyMap<string, boolean>): TreeRow[] {
  const { filter, job } = state
  const code = codeOf(state.about)
  const engines = pageServers(state)
  const columns = engines.length > 1 ? engines : []
  const canRun = isBusy(state) ? [] : engines.filter((name) => isRunnable(state, name))
  const statesOf = (inside: readonly TestNode[]) => {
    const states = inside.map((test) => engines.map((name) => stateOf(test, name, job)))
    const old = inside.map((test) => engines.map((name) => isOld(test, name, job, code)))
    const [state, ofColumns] = [together(states.flat()), columns.map((_, index) => together(states.map((each) => each[index]!)))]
    return {
      state,
      states: ofColumns,
      labels: columns.map((name, index) => `${name}: ${amountsOf(states.map((each) => each[index]!))}`),
      // A group is only as fresh as the oldest result that its mark stands for.
      isOld: states.some((each, test) => each.some((one, index) => one === state && old[test]![index])),
      areOld: ofColumns.map((one, index) => states.some((each, test) => each[index] === one && old[test]![index]!)),
    }
  }
  const runOf = (inside: readonly TestNode[]): Pick<TreeRow, "run"> => {
    const amount = inside.filter((test) => test.listed).length
    return canRun.length > 0 && amount > 0 ? { run: `Run ${count(amount, "test")} on ${canRun.join(", then ")}` } : {}
  }
  const row = (test: TestNode, level: number, name: string): TreeRow => {
    const runs = engines.flatMap((name) => latestRun(test, name) ?? [])
    const before = runs.find((run) => run.before !== undefined)?.before
    return {
      key: test.key, level, name, ...statesOf([test]),
      ...(before && { note: `was ${STATE_WORDS[before].toLowerCase()}` }),
      title: () => [test.file, runs[0] ? `Last run ${ago(runs[0].modified)}` : "Not run yet", ...runs.filter(({ reason }) => reason !== undefined).map((run) => resultIn(test, run.engine, job))].join("\n"),
      labels: columns.map((name) => resultIn(test, name, job)),
    }
  }
  const rows = shown.flatMap((section): TreeRow[] => {
    const { id, kind, subject, tests: inside } = section
    const key = sectionKey(id)
    const expanded = turned.get(key) ?? (kind === "failed" || kind === "changed" || (isNarrow(filter) && ((kind !== "unsupported" && kind !== "gone") || shown.length === 1)))
    const top: TreeRow = {
      key, level: 0, name: subject ?? SECTION_NAMES[kind as keyof typeof SECTION_NAMES], note: String(inside.length), ...statesOf(inside), expanded, ...runOf(inside),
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
        { key, level: 1, name, note: String(family.length), ...statesOf(family), expanded, ...runOf(family) },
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

function emptyTree(actions: Actions, all: Catalog, rows: readonly TreeRow[], { runs }: AppState): Node | undefined {
  if (!runs) return h("p", { class: "note" }, "Loading runs")
  if (rows.length > 0) return undefined
  if (all.tests.length === 0) return h("p", { class: "note" }, "No runs yet. They appear here as soon as a test finishes.")
  return h("p", { class: "note" }, "No test matches. ", h("button", { "data-key": "clear", onclick: () => actions.setFilter(NO_FILTER) }, "Clear the filter"))
}
