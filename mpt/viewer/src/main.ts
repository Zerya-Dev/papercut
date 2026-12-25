import "./style.css"
import type { RunFile, RunStep } from "../../src/protocol.ts"
import { advance, sameTest } from "../shared/job.ts"
import type { RunProgress, TestRef } from "../shared/runner.ts"
import { parseRunFile } from "../shared/run-file.ts"
import type { Actions } from "./actions.ts"
import { placeFor, readAddress, writeAddress } from "./address.ts"
import { client } from "./client.ts"
import { catalog, hasResult, latestRun, type Run, runToOpen } from "./model/catalog.ts"
import { engineOf } from "./model/list.ts"
import { withSteps } from "./model/live.ts"
import { isEmpty, openRun as opened } from "./model/opened.ts"
import { listenToKeys, playback, sceneKeys } from "./playback.ts"
import { Looks } from "./scene/looks.ts"
import { Resources } from "./scene/resources.ts"
import { type AppState, EMPTY, Store, type View, VIEWS } from "./state.ts"
import { signalsView } from "./ui/analyser.ts"
import { h, render } from "./ui/dom.ts"
import { enginesView } from "./ui/engines.ts"
import { testHeader } from "./ui/header.ts"
import { networkView } from "./ui/network.ts"
import { overviewOf } from "./ui/overview.ts"
import { helpDialog, texturesCard, verdictBar } from "./ui/notices.ts"
import { sceneView } from "./ui/scene.ts"
import { shell, showScreen } from "./ui/shell.ts"
import { flight } from "./ui/flight.ts"
import { sidebar } from "./ui/sidebar.ts"
import { sourceView } from "./ui/source.ts"
import { stepList } from "./ui/steps.ts"
import { tapeView } from "./ui/tape.ts"
import { expectedView, logView, tabs } from "./ui/tabs.ts"
import { tickPanel } from "./ui/tick-panel.ts"

/** The tabs that say something about a test that did not run. */
const WITHOUT_RUN: readonly View[] = ["source", "engines", "network"]

const start = readAddress(location.search)
const store = new Store({
  ...EMPTY,
  runId: start.run,
  test: start.test,
  view: start.view,
  tick: start.tick ?? 0,
  side: start.side,
  selected: start.block,
  filter: start.filter,
  textures: localStorage.getItem("textures") !== "off",
  consentClosed: localStorage.getItem("consent") !== "open",
})

// ---- Runs

const files = new Map<string, { modified: number; text: Promise<string> }>()

function text(run: { id: string; modified: number }): Promise<string> {
  let file = files.get(run.id)
  if (file?.modified !== run.modified) {
    file = { modified: run.modified, text: client.run(run.id) }
    files.set(run.id, file)
  }
  return file.text
}

async function load(run: Run): Promise<RunFile> {
  return parseRunFile(await text(run))
}

const GROWS_WITHIN_MS = 2500

let opening = 0
let openedAt = 0
let settled: ReturnType<typeof setTimeout> | undefined

/** Shows the run in `runId`. `keep` holds the tick, for a link or for a run that was written again. */
async function show({ tick, player }: { tick?: number | undefined; player?: string | undefined } = {}) {
  const { runs, runId } = store.state
  const turn = ++opening
  if (!runs) return
  if (runId === undefined) return store.set({ opened: undefined, problem: undefined })
  const entry = runs.find((run) => run.id === runId)
  if (!entry) return store.set({ opened: undefined, problem: "This run is not in the folder any more. It may have been deleted, or the link comes from another computer." })
  if ("broken" in entry) return store.set({ opened: undefined, test: undefined, problem: entry.broken })
  try {
    const run = await load(entry)
    if (turn !== opening) return
    openedAt = entry.modified
    const next = opened(entry.id, run, player)
    const { opened: before, tick: now } = store.state
    const same = before?.id === entry.id ? before : undefined
    const live = run.outcome === "explored" && (same ? next.lastTick > same.lastTick : Date.now() - entry.modified < GROWS_WITHIN_MS)
    const atEnd = same ? now === same.lastTick : tick === undefined
    const first = live && atEnd ? next.lastTick : tick === undefined ? (next.difference?.tick ?? next.steps[0]?.tick ?? 0) : same ? now : tick
    if (live) {
      clearTimeout(settled)
      settled = setTimeout(() => store.set({ growing: false }), GROWS_WITHIN_MS)
    }
    store.set({
      opened: next,
      live: false,
      problem: undefined,
      test: { file: entry.file, name: entry.name },
      tick: Math.min(first, next.lastTick),
      growing: live || (same !== undefined && store.state.growing),
      side: next.expected ? store.state.side : "actual",
      ...(!same && { step: undefined, before: undefined }),
      ...(!same && store.state.selected === undefined && { selected: next.difference?.key }),
    })
    void askForTextures(run.engine.minecraft)
  } catch (error) {
    if (turn === opening) store.set({ opened: undefined, problem: (error as Error).message })
  }
}

/** The run that a person asked for with the button of the open test. It is shown as soon as it is there. */
let awaited: { engine: string; since: number } | undefined

const fromLink = () => placeFor(start, store.state.runId, store.state.test)

let refreshing: Promise<void> | undefined
let again = false

/** The tests that run right now, as far as the runner told. Files can run side by side. */
const going = new Map<string, { test: TestRef; engine: string; run: RunFile | undefined; steps: RunStep[] }>()
const goingKey = ({ file, name }: TestRef) => `${file}\n${name}`
/** A large scene takes long to draw, and most of the time must stay free for the person. */
const LIVE_REST = 4
let drawing: ReturnType<typeof setTimeout> | undefined
let liveRest = 0

/** The steps are only kept until somebody looks at the test. */
function followLive({ test, engine, step }: Extract<RunProgress, { kind: "step" }>) {
  const key = goingKey(test)
  const now = going.get(key) ?? { test, engine, run: undefined, steps: [] }
  going.set(key, now)
  now.steps.push(step)
  const { test: open } = store.state
  if (open && sameTest(open, test)) drawing ??= setTimeout(showLive, liveRest)
}

/** Only for the test that is open, and not over the run of another engine that a person looks at. */
function showLive() {
  drawing = undefined
  const began = performance.now()
  const { test, opened: before, live, tick, runs, runId } = store.state
  const now = test && going.get(goingKey(test))
  if (!now) return
  const { engine } = now
  const shown = runs?.find(({ id }) => id === runId)
  if (!live && awaited?.engine !== engine && shown && !("broken" in shown) && shown.engine !== engine) return
  const run = now.run = withSteps(now.run, { file: now.test.file, name: now.test.name }, engine, now.steps.splice(0))
  if (!run) return
  const next = opened(`live ${engine}`, run, live ? before?.player : undefined)
  const follows = !live || tick === before?.run.lastTick
  opening++
  store.set({ opened: next, live: true, problem: undefined, ...(follows && { tick: run.lastTick, step: undefined, before: undefined, selected: undefined }) })
  requestAnimationFrame(() => (liveRest = (performance.now() - began) * LIVE_REST))
  void askForTextures(run.engine.minecraft)
}

/** Without a test, all of them have ended. */
function endLive(ended?: TestRef) {
  if (ended) going.delete(goingKey(ended))
  else going.clear()
  const { live, test } = store.state
  if (!live || (ended && !(test && sameTest(ended, test)))) return
  store.set({ live: false, opened: undefined })
  void refreshRuns().catch(report)
}

/** While many tests run, a new file comes several times a second. Nobody reads that fast. */
const REST_WHILE_RUNNING_MS = 1000

/** One at a time, so that a file that changes all the time cannot overtake its own loading. */
function refreshRuns(): Promise<void> {
  again = refreshing !== undefined
  return refreshing ??= readRuns().then(() => (store.state.job?.status === "running" && !awaited ? wait(REST_WHILE_RUNNING_MS) : undefined)).finally(() => {
    refreshing = undefined
    if (again) refreshRuns().catch(report)
  })
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

async function readRuns() {
  void refreshAbout().catch(report)
  const runs = await client.runs()
  const { runId, test, opened } = store.state
  store.set({ runs })
  const fresh = awaited && test && runs.find((run) => !("broken" in run) && sameTest(run, test) && run.engine === awaited!.engine && run.modified >= awaited!.since)
  if (fresh) {
    awaited = undefined
    if (fresh.id !== runId) store.set({ runId: fresh.id })
    return show({ player: opened?.player })
  }
  const current = runs.find((run) => run.id === runId)
  if (runId === undefined) return chooseRun()
  if (!opened || (current && current.modified !== openedAt)) await show(opened ? { tick: store.state.tick, player: opened.player } : fromLink())
  else if (!current && !test) await show()
}

function runOf(test: TestRef): Run | undefined {
  const { tests, runs, filter } = store.state
  const { find, engines } = catalog(tests, runs)
  const node = find(test)
  return node && runToOpen(node, engines, filter.engine)
}

/** A link can name only a test. Without one, the page shows the summary of all tests. */
function chooseRun(): Promise<void> {
  const { test } = store.state
  const run = test && runOf(test)
  if (run) store.set({ runId: run.id })
  return show(fromLink())
}

async function refreshTests() {
  const tests = await client.tests()
  // The same list again would redraw everything that depends on it.
  if (JSON.stringify(tests) !== JSON.stringify(store.state.tests)) store.set({ tests })
}

/** Every commit makes the results that are there older. */
async function refreshAbout() {
  const about = await client.about()
  if (JSON.stringify(about) !== JSON.stringify(store.state.about)) store.set({ about })
}

// ---- Textures

let resources: Resources | undefined
let version: string | undefined

async function askForTextures(wanted: string) {
  if (version === wanted) return
  version = wanted
  resources = undefined
  for (const view of [scene, tape]) view.setLooks(new Looks())
  const assets = await client.assets(wanted)
  if (version !== wanted) return
  store.set({ assets })
  if (assets.state === "ready") await loadTextures(wanted)
}

async function loadTextures(wanted: string) {
  const loaded = await Resources.load(await client.assetPack(wanted))
  if (version !== wanted) return
  resources = loaded
  dress()
}

function dress() {
  for (const view of [scene, tape]) view.setLooks(new Looks(store.state.textures ? resources : undefined))
}

// ---- What a person can do

const { actions: moves, pause } = playback(store, (player) => void show({ tick: store.state.tick, player }))

const actions: Actions = {
  ...moves,
  openTest(test) {
    pause()
    store.set({ test, runId: undefined, live: false, opened: undefined, problem: undefined, selected: undefined, side: "actual" })
    const run = runOf(test)
    if (run) store.set({ runId: run.id })
    void show()
  },
  openRun(id) {
    const { opened: before, tick, live } = store.state
    if (id === store.state.runId && !live) return
    pause()
    awaited = undefined
    const entry = store.state.runs?.find((run) => run.id === id)
    const sameTestOpen = before && entry && !("broken" in entry) && sameTest(entry, before.run.test)
    store.set({ runId: id, live: false, ...(!sameTestOpen && { selected: undefined, opened: undefined }) })
    void show(sameTestOpen ? { tick } : {})
  },
  close() {
    pause()
    opening++
    store.set({ test: undefined, runId: undefined, live: false, opened: undefined, problem: undefined, selected: undefined, side: "actual" })
  },
  setView(view) {
    store.set({ view })
  },
  setFilter(filter) {
    store.set({ filter: { ...store.state.filter, ...filter } })
  },
  openInEditor(line) {
    const { test } = store.state
    if (test) client.openInEditor(test.file, line).catch(report)
  },
  run(request) {
    awaited = request.name === undefined ? undefined : { engine: request.engine, since: Date.now() }
    client.start(request).catch(report)
  },
  stop() {
    client.stop().catch(report)
  },
  downloadTextures() {
    if (version) client.downloadAssets(version).catch(report)
  },
  setTextures(textures) {
    localStorage.setItem("textures", textures ? "on" : "off")
    store.set({ textures })
  },
  closeConsent(closed) {
    localStorage.setItem("consent", closed ? "closed" : "open")
    store.set({ consentClosed: closed })
  },
  toggleTheme() {
    const theme = isDark() ? "light" : "dark"
    localStorage.setItem("theme", theme)
    document.documentElement.dataset.theme = theme
    scene.themeChanged()
    tape.themeChanged()
  },
  help() {
    help.showModal()
  },
}

function report(error: unknown) {
  message.textContent = `Request failed: ${(error as Error).message}`
  message.hidden = false
  setTimeout(() => (message.hidden = true), 6000)
}

const isDark = () => document.documentElement.dataset.theme !== "light"

function neighbourTest(direction: 1 | -1) {
  const { test } = store.state
  const visible = tests.order()
  const index = visible.findIndex((other) => test && sameTest(other, test))
  const next = visible[index < 0 ? 0 : index + direction]
  if (next) actions.openTest(next)
}

// ---- Page

const theme = localStorage.getItem("theme")
if (theme === "light") document.documentElement.dataset.theme = theme

const help = helpDialog()
const message = h("p", { class: "message", role: "alert", hidden: true })
const offline = h("p", { class: "message", role: "status", hidden: true }, "Lost connection to the viewer. Run mpt view again, and this page reconnects automatically.")
const scene = sceneView(store, actions)
const texturesChoice = texturesCard(store, actions, (version) =>
  `Block models and textures of Minecraft ${version} can be downloaded from Mojang's servers into your cache folder, about 43 MB.`)
const empty = h("section", { class: "empty" })
const overview = overviewOf(store, actions)
const tests = sidebar(store, actions)
const tape = tapeView(store, actions)
tape.element.append(texturesChoice)
const steps = stepList(store, actions)
const stage = h("div", { class: "test-view" }, testHeader(store, actions), verdictBar(store, actions), tape.element, steps, scene.element, tabs(store, actions.setView, [
  ["changes", "Changes", tickPanel(store, actions)],
  ["expected", "Expected", expectedView(store, actions)],
  ["signals", "Signals", signalsView(store, actions)],
  ["source", "Source", sourceView(store, actions, client.source)],
  ["log", "Log", logView(store, actions)],
  ["engines", "Engines", enginesView(store, actions, load)],
  ["network", "Network", networkView(store, actions, client)],
]))
const verdict = stage.children[1] as HTMLElement
scene.element.after(empty)
const { toggle: toggleFlight } = flight(store, actions, scene, stage)
document.body.append(...shell(tests.element, h("main", {}, overview, stage)), help, message, offline)

store.listen((state, changed) => {
  offline.hidden = state.connected
  if (changed("view", "opened", "problem", "runs", "test", "runId", "tests", "job")) {
    const open = state.runId !== undefined || state.test !== undefined
    overview.hidden = open
    stage.hidden = !open
    showScreen(open ? "detail" : "tests")
    const content = emptyState(state)
    render(empty, content)
    empty.hidden = !content
    stage.classList.toggle("no-scene", content !== undefined)
    stage.classList.toggle("no-tab", content !== undefined && !WITHOUT_RUN.includes(state.view))
    stage.classList.toggle("refused", state.opened !== undefined && isEmpty(state.opened))
    for (const part of [scene.element, verdict, tape.element, steps]) part.hidden = content !== undefined
  }
  if (changed("textures")) dress()
  if (changed("runId", "test", "view", "tick", "side", "selected", "opened", "filter")) keepAddress(state)
  if (changed("test")) document.title = state.test ? `${state.test.name}, MPT` : "Minecraft Platform Test"
})

function emptyState({ opened, problem, runs, test, runId, job }: AppState): Node | undefined {
  if (!runs) return h("p", { class: "note" }, "Loading runs")
  if (problem) return h("div", {}, h("h2", {}, "This run cannot be shown"), h("p", {}, problem), h("p", { class: "note" }, "The page tries again as soon as the file changes."))
  if (opened) return isEmpty(opened) ? refused(opened.run) : undefined
  if (runId) return h("p", { class: "note" }, "Loading the run")
  if (test && job?.status === "running" && job.tests.some((each) => each.state === "running" && sameTest(each, test))) {
    return h("div", {}, h("h2", {}, "Running"), h("p", { class: "note" }, "The steps appear when the test ends."))
  }
  return test && h("div", {}, h("h2", {}, "This test has no run yet"), h("p", { class: "note" }, "Run it to see its scene, tick by tick."))
}

/** Why there is no scene, and where there is one. */
function refused({ test, engine, engineName = engine.engine, outcome, reason }: RunFile): Node {
  const { tests, runs } = store.state
  const { find, engines } = catalog(tests, runs)
  const node = find(test)
  const others = node ? engines.flatMap((name) => latestRun(node, name) ?? []).filter((run) => run.engine !== engineName && hasResult(run)) : []
  return h("div", {},
    h("h2", {}, outcome === "unsupported" ? `This test does not run on ${engineName}` : `This test did not start on ${engineName}`),
    reason !== undefined && h("p", { class: outcome === "unsupported" ? "note" : "problem" }, reason),
    others.length > 0 && h("div", { class: "row" }, others.map(({ id, engine }) => h("button", { "data-key": `instead ${engine}`, "data-run": id, onclick: () => actions.openRun(id) }, `Open on ${engine}`))))
}

/** The run or test and the view that the address shows now. */
let place: string | undefined
/** Browsers refuse many changes in a short time, and playing changes the tick all the time. */
const ADDRESS_RESTS_MS = 250
let saving: ReturnType<typeof setTimeout> | undefined

/** Another test or view is a step in the browser's history, another tick or word in the search is not. */
function keepAddress(state: AppState) {
  const { runs, runId, test, view } = state
  if (!runs) return
  const next = JSON.stringify([runId ?? test ?? null, view])
  if (place === undefined || place === next) saving ??= setTimeout(() => saveAddress("replaceState"), ADDRESS_RESTS_MS)
  else saveAddress("pushState")
  place = next
}

function saveAddress(how: "pushState" | "replaceState") {
  clearTimeout(saving)
  saving = undefined
  const { runId, test, view, tick, side, opened, selected, filter } = store.state
  history[how](null, "", writeAddress({
    filter,
    view,
    side,
    ...(runId && { run: runId }),
    ...(test && { test }),
    ...(opened ? { tick } : start.run === runId && start.tick !== undefined && { tick: start.tick }),
    ...(opened && opened.players.length > 1 && { player: opened.player }),
    ...(selected && { block: selected }),
  }))
}

addEventListener("popstate", () => {
  clearTimeout(saving)
  saving = undefined
  const { run, test, view, tick, side, player, block, filter } = readAddress(location.search)
  place = JSON.stringify([run ?? test ?? null, view])
  const same = run !== undefined && run === store.state.runId
  store.set({ runId: run, ...(!same && { test }), view, side, filter, selected: block, ...(tick !== undefined && same && { tick }) })
  if (!same) void show({ tick, player })
})

const KEYS: Record<string, () => void> = {
  ...sceneKeys(store, actions, scene),
  v: toggleFlight,
  j: () => neighbourTest(1),
  k: () => neighbourTest(-1),
  ...Object.fromEntries(VIEWS.map((view, index) => [index + 1, () => actions.setView(view)])),
  r: () => {
    const { filter, test, tests, runs } = store.state
    const engine = engineOf(catalog(tests, runs), filter)
    if (engine && test && tests?.runner && tests.engines.includes(engine)) actions.run({ engine, ...test })
  },
  b: () => actions.setTextures(!store.state.textures),
  t: () => actions.toggleTheme(),
  "/": () => document.querySelector<HTMLInputElement>("#search")?.focus(),
  "?": () => actions.help(),
  ...(["ArrowDown", "ArrowUp"] as const).reduce((keys, key) => ({ ...keys, [key]: () => (store.state.opened ? actions.moveStep(key === "ArrowDown" ? 1 : -1) : tests.focus()) }), {}),
  Escape() {
    actions.close()
    tests.focus()
  },
}

listenToKeys(KEYS, () => help.open)

// Somebody who comes back from the editor may have changed the tests.
addEventListener("focus", () => void Promise.all([refreshTests(), refreshAbout()]).catch(report))

client.listen((event) => {
  switch (event.kind) {
    case "runs":
      return void refreshRuns().catch(report)
    case "job":
      return store.set({ job: event.job })
    case "job-update": {
      const { update } = event
      if (update.kind === "progress" && update.progress.kind === "step") return followLive(update.progress)
      store.set({ job: store.state.job && advance(store.state.job, update) })
      // Also when it was stopped, so that no half run stays open. A finished one has a file by now.
      if (update.kind === "end") endLive()
      else if (update.progress.kind === "finished") endLive(update.progress.test)
      return
    }
    case "assets":
      if (event.version !== version) return
      store.set({ assets: event.status })
      if (event.status.state === "ready") void loadTextures(event.version)
  }
}, (connected) => {
  store.set({ connected })
  // Also after a connection that was lost or let go, when anything may have changed.
  if (connected) void refreshTests().then(refreshRuns).catch(report)
})
