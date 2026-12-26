import { Looks } from "@mpt/scene"
import { Resources } from "@mpt/scene/resources"
import "./style.css"
import type { BenchFile } from "../../src/bench/result.ts"
import type { RunFile, RunStep } from "../../src/protocol.ts"
import { lastOf } from "./model/once.ts"
import { advance, covers, type Job, sameTest } from "../shared/job.ts"
import type { RunProgress, TestRef } from "../shared/runner.ts"
import { plainName } from "../shared/network.ts"
import { ROUNDS } from "../shared/bench.ts"
import { parseRunFile } from "../shared/run-file.ts"
import type { Actions } from "./actions.ts"
import { placeFor, readAddress, writeAddress } from "./address.ts"
import { client } from "./client.ts"
import { benchToShow } from "./model/bench.ts"
import { catalog, hasResult, latestRun, type Run, runToOpen } from "./model/catalog.ts"
import { withSteps } from "./model/live.ts"
import { isEmpty, type Opened, openRun as opened, recordedOf, troubleOf } from "./model/opened.ts"
import { RECORDING, rightOf, serversOf, serversToMeasure } from "./model/servers.ts"
import { listenToKeys, playback, sceneKeys } from "./playback.ts"
import { type AppState, EMPTY, needOf, pageServers, serverShown, serversToRun, Store, type View, VIEWS, withRange } from "./state.ts"
import { signalsView } from "./ui/analyser.ts"
import { benchMain, benchSide, scenesToMeasure } from "./ui/bench.ts"
import { border } from "./ui/border.ts"
import { h, render } from "./ui/dom.ts"
import { runButton, testHeader } from "./ui/header.ts"
import { networkView } from "./ui/network.ts"
import { overviewOf } from "./ui/overview.ts"
import { panesOf } from "./ui/panes.ts"
import { isAbout, jobView, outputDialog } from "./ui/job.ts"
import { chooseDrawing, helpDialog, texturesCard, verdictBar } from "./ui/notices.ts"
import { sceneView } from "./ui/scene.ts"
import { shell, showScreen } from "./ui/shell.ts"
import { flight } from "./ui/flight.ts"
import { serversView } from "./ui/servers.ts"
import { sidebar } from "./ui/sidebar.ts"
import { sourceView } from "./ui/source.ts"
import { stepList } from "./ui/steps.ts"
import { tapeView } from "./ui/tape.ts"
import { logView, tabs } from "./ui/tabs.ts"
import { tickPanel } from "./ui/tick-panel.ts"
import { plainReason } from "./model/steps.ts"

/** The tabs that say something about a test that did not run. */
const WITHOUT_RUN: readonly View[] = ["source", "servers", "network"]

const savedNames = (key: string): string[] | undefined => localStorage.getItem(key)?.split("\n").filter(Boolean)
const start = readAddress(location.search)
const store = new Store<AppState>({
  ...EMPTY,
  isBench: start.bench !== undefined,
  benchId: start.bench || undefined,
  runId: start.run,
  test: start.test,
  view: start.view,
  tick: start.tick ?? 0,
  isRecording: start.isRecording,
  compared: start.compared,
  main: start.main ?? localStorage.getItem("server") ?? undefined,
  others: start.others ?? savedNames("compare") ?? [],
  benchServers: savedNames("bench servers"),
  benchScenes: savedNames("bench scenes"),
  benchRounds: ROUNDS.find((rounds) => String(rounds) === localStorage.getItem("bench rounds")) ?? ROUNDS[0],
  selected: start.block,
  filter: start.filter,
  textures: localStorage.getItem("textures") !== "off",
  consentClosed: localStorage.getItem("consent") !== "open",
}, withRange)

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
    const own = opened(entry.id, run, player)
    const recorded = store.state.isRecording ? recordedOf(own) : undefined
    const next = recorded ?? own
    const name = recorded ? RECORDING : plainName(entry.engine)
    const beside = await besideOf(own, name)
    if (turn !== opening) return
    openedAt = entry.modified
    const { opened: before, tick: now } = store.state
    const same = before?.id === next.id ? before : undefined
    const live = run.outcome === "explored" && (same ? next.lastTick > same.lastTick : Date.now() - entry.modified < GROWS_WITHIN_MS)
    const trouble = troubleOf(next) ?? (beside && troubleOf(beside.opened))
    const atEnd = same ? now === same.lastTick : tick === undefined
    const first = live && atEnd ? next.lastTick : tick === undefined ? (trouble?.tick ?? next.steps[0]?.tick ?? 0) : same ? now : tick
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
      name,
      beside,
      isRecording: recorded !== undefined,
      server: undefined,
      ...(!same && { step: undefined }),
      ...(!same && store.state.selected === undefined && { selected: trouble?.key }),
    })
    void askForTextures(run.engine.minecraft)
  } catch (error) {
    if (turn === opening) store.set({ opened: undefined, problem: (error as Error).message })
  }
}

/** What stands in the second scene, next to the run `own` that the first one shows as `left`. */
async function besideOf(own: Opened, left: string): Promise<AppState["beside"]> {
  const { tests, runs, compared } = store.state
  const servers = pageServers(store.state)
  const test = catalog(tests, runs).find(own.run.test)
  if (servers.length < 2 || !test) return undefined
  const recorded = recordedOf(own)
  const name = rightOf(test, servers, left, compared, recorded !== undefined)
  if (name === RECORDING) return { name, opened: recorded! }
  const run = name === undefined ? undefined : latestRun(test, name)
  if (!run) return undefined
  // Its file may be gone, or half written, and that is no reason to hide the first scene.
  return load(run).then((file) => ({ name: name!, opened: opened(run.id, file, own.player), modified: run.modified }), () => undefined)
}

let besideTurn = 0

/** After something else than the open run has changed. */
async function refreshBeside() {
  const turn = ++besideTurn
  const { opened: own, name, isRecording, live } = store.state
  if (!own || name === undefined) return
  const beside = isRecording ? await besideOfRecording() : await besideOf(own, name)
  if (turn !== besideTurn || store.state.opened !== own && !live) return
  const keyOf = (side: AppState["beside"]) => JSON.stringify([side?.name, side?.opened.id, side?.opened.player, side?.modified])
  if (keyOf(beside) !== keyOf(store.state.beside)) store.set({ beside })
}

async function besideOfRecording(): Promise<AppState["beside"]> {
  const { runs, runId, opened: shown } = store.state
  const entry = runs?.find(({ id }) => id === runId)
  return entry && !("broken" in entry) ? besideOf(opened(entry.id, await load(entry), shown?.player), RECORDING) : undefined
}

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
  const { test, opened: before, live, tick, runs, runId, awaited } = store.state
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
  store.set({ opened: next, name: engine, isRecording: false, live: true, problem: undefined, ...(follows && { tick: run.lastTick, step: undefined, selected: undefined }) })
  if (!live) void refreshBeside().catch(report)
  requestAnimationFrame(() => (liveRest = (performance.now() - began) * LIVE_REST))
  void askForTextures(run.engine.minecraft)
}

/** Without a test, all of them have ended. */
function endLive(ended?: TestRef) {
  if (ended) going.delete(goingKey(ended))
  else going.clear()
  const { live, test, awaited } = store.state
  // Its file opens in the place of the live run.
  if (!live || (ended && (awaited || !(test && sameTest(ended, test))))) return
  store.set({ live: false, opened: undefined })
  void refreshRuns().catch(report)
}

/** While many tests run, a new file comes several times a second. Nobody reads that fast. */
const REST_WHILE_RUNNING_MS = 1000

/** One at a time, so that a file that changes all the time cannot overtake its own loading. */
function refreshRuns(): Promise<void> {
  again = refreshing !== undefined
  return refreshing ??= readRuns().then(() => (store.state.job?.status === "running" && !store.state.awaited ? wait(REST_WHILE_RUNNING_MS) : undefined)).finally(() => {
    refreshing = undefined
    if (again) refreshRuns().catch(report)
  })
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

async function readRuns() {
  void refreshAbout().catch(report)
  const runs = await client.runs()
  const { runId, test, opened, awaited, job } = store.state
  store.set({ runs })
  if (awaited && test) {
    const fresh = runs.find((run) => !("broken" in run) && sameTest(run, test) && run.engine === awaited.engine && run.modified >= awaited.since)
    // Of a test that still runs, the steps tell more than its file.
    if (!fresh || job?.tests.some((each) => each.state === "running" && sameTest(each, test))) return
    store.set({ runId: fresh.id, awaited: undefined })
    return show({ player: opened?.player })
  }
  const current = runs.find((run) => run.id === runId)
  if (runId === undefined) return chooseRun()
  if (!opened || (current && current.modified !== openedAt)) await show(opened ? { tick: store.state.tick, player: opened.player } : fromLink())
  else if (!current && !test) await show()
  else await refreshBeside()
}

function runOf(test: TestRef): Run | undefined {
  const { tests, runs } = store.state
  const { find, engines } = catalog(tests, runs)
  const node = find(test)
  return node && runToOpen(node, serversOf(node, engines, pageServers(store.state)))
}

/** A link can name only a test. Without one, the page shows the summary of all tests. */
function chooseRun(): Promise<void> {
  const { test } = store.state
  const run = test && runOf(test)
  if (run) store.set({ runId: run.id })
  return show(fromLink())
}

/** The awaited run has ended without a file, for example because somebody stopped it. What broke stays on the page. */
async function endWaiting(status: Job["status"]) {
  const { awaited } = store.state
  if (!awaited) return
  await refreshRuns()
  await readRuns()
  if (status === "broken" || store.state.awaited !== awaited) return
  store.set({ awaited: undefined, live: false, opened: undefined })
  await chooseRun()
}

async function refreshTests() {
  const tests = await client.tests()
  // The same list again would redraw everything that depends on it.
  if (JSON.stringify(tests) !== JSON.stringify(store.state.tests)) store.set({ tests })
}

async function refreshChunks() {
  const hasChunks = (await client.terrain()).length > 0
  store.set({ hasChunks })
}

/** Every commit makes the results that are there older. */
async function refreshAbout() {
  const about = await client.about()
  if (JSON.stringify(about) !== JSON.stringify(store.state.about)) store.set({ about })
}

// ---- Benchmarks

let measured: Promise<void> | undefined
let measuredAgain = false

/** One at a time, as with the runs. */
function refreshBenches(): Promise<void> {
  measuredAgain = measured !== undefined
  return measured ??= readBenches().finally(() => {
    measured = undefined
    if (measuredAgain) refreshBenches().catch(report)
  })
}

async function readBenches() {
  const benches = await client.benches()
  store.set({ benches })
  await loadBench()
}

async function loadBench() {
  const { benches, benchId, bench } = store.state
  const entry = benchToShow(benches, benchId)
  if (!entry || (bench?.id === entry.id && bench.modified === entry.modified)) return
  const file: BenchFile = await client.bench(entry.id)
  if (benchToShow(store.state.benches, store.state.benchId)?.id === entry.id) store.set({ bench: { id: entry.id, modified: entry.modified, file } })
}

// ---- Textures

let resources: Resources | undefined
let version: string | undefined

async function askForTextures(wanted: string) {
  if (version === wanted) return
  version = wanted
  resources = undefined
  const looks = new Looks()
  for (const view of [scene, second, tape]) view.setLooks(looks)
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
  const looks = new Looks(store.state.textures ? resources : undefined)
  for (const view of [scene, second, tape]) view.setLooks(looks)
}

// ---- What a person can do

const NOTHING_OPEN = { runId: undefined, server: undefined, isRecording: false, awaited: undefined, live: false, opened: undefined, name: undefined, beside: undefined, problem: undefined, selected: undefined } satisfies Partial<AppState>

const { actions: moves, pause } = playback(store, (player) => void show({ tick: store.state.tick, player }))

const actions: Actions = {
  ...moves,
  openTest(test) {
    pause()
    store.set({ ...NOTHING_OPEN, test })
    const run = runOf(test)
    if (run) store.set({ runId: run.id })
    void show()
  },
  openRun(id) {
    const { opened: before, tick, live, isRecording } = store.state
    if (id === store.state.runId && !live && !isRecording) return
    pause()
    const entry = store.state.runs?.find((run) => run.id === id)
    const sameTestOpen = before && entry && !("broken" in entry) && sameTest(entry, before.run.test)
    store.set({ runId: id, server: undefined, isRecording: false, awaited: undefined, live: false, ...(!sameTestOpen && { selected: undefined, opened: undefined }) })
    void show(sameTestOpen ? { tick } : {})
  },
  close() {
    pause()
    opening++
    store.set({ ...NOTHING_OPEN, test: undefined })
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
  run(request, [engine, ...more]) {
    if (engine === undefined) return
    const { test, opened } = store.state
    // A second scene stays, and only the one of this server gets a new run.
    const isAlone = opened === undefined || pageServers(store.state).length < 2
    const isAsked = test && (request.name === test.name || (!opened && covers({ ...request, engine }, test)))
    if (isAsked && more.length === 0 && isAlone) {
      pause()
      opening++
      store.set({ ...NOTHING_OPEN, awaited: { engine, since: Date.now() } })
    }
    client.start({ ...request, engine, ...(more.length > 0 && { more }) }).catch((error: unknown) => {
      report(error)
      if (!store.state.awaited) return
      store.set({ awaited: undefined })
      void chooseRun()
    })
  },
  showServer(name) {
    const { test, tests, runs, runId, beside, name: shown } = store.state
    const node = test && catalog(tests, runs).find(test)
    if (!node || name === shown) return
    if (name === beside?.name) store.set({ compared: shown })
    if (name === RECORDING) {
      pause()
      store.set({ isRecording: true })
      return void show({ tick: store.state.tick })
    }
    const run = latestRun(node, name)
    if (!run) {
      pause()
      opening++
      return store.set({ ...NOTHING_OPEN, server: name })
    }
    if (run.id !== runId) return actions.openRun(run.id)
    store.set({ isRecording: false })
    void show({ tick: store.state.tick })
  },
  compareWith(name) {
    const { name: left, beside } = store.state
    if (name === left && beside) return actions.showServer(beside.name)
    store.set({ compared: name })
    void refreshBeside().catch(report)
  },
  setMain(name) {
    const [before, ...others] = pageServers(store.state)
    if (name === before) return
    localStorage.setItem("server", name)
    store.set({ main: name })
    if (others.includes(name)) actions.compare(others.map((each) => (each === name ? before! : each)))
    if (store.state.test) actions.showServer(name)
  },
  compare(others) {
    localStorage.setItem("compare", others.join("\n"))
    const { test, runs, runId, view } = store.state
    store.set({ others, compared: undefined, ...(others.length === 0 && view === "servers" && { view: "changes" }) })
    const run = others.length === 0 && test && runOf(test)
    const open = runs?.find(({ id }) => id === runId)
    if (run && open && !("broken" in open) && open.engine !== run.engine) return actions.openRun(run.id)
    if (run && store.state.isRecording) return actions.showServer(run.engine)
    void refreshBeside().catch(report)
  },
  showBenches(isBench) {
    pause()
    store.set({ isBench })
    if (isBench) void refreshBenches().catch(report)
  },
  openBench(id) {
    store.set({ benchId: id === store.state.benches?.runs[0]?.id ? undefined : id })
    showScreen("detail")
    void loadBench().catch(report)
  },
  startBench(wish) {
    store.set({ benchId: undefined })
    showScreen("detail")
    client.startBench(wish).catch(report)
  },
  stopBench() {
    client.stopBench().catch(report)
  },
  switchScene(name) {
    const chosen = scenesToMeasure(store.state)
    const next = chosen.includes(name) ? chosen.filter((each) => each !== name) : [...chosen, name]
    localStorage.setItem("bench scenes", next.join("\n"))
    store.set({ benchScenes: next })
  },
  setRounds(benchRounds) {
    localStorage.setItem("bench rounds", String(benchRounds))
    store.set({ benchRounds })
  },
  switchBenchServer(name) {
    const { tests, runs, benchServers } = store.state
    const chosen = serversToMeasure(catalog(tests, runs).engines, benchServers)
    const next = chosen.includes(name) ? chosen.filter((each) => each !== name) : [...chosen, name]
    localStorage.setItem("bench servers", next.join("\n"))
    store.set({ benchServers: next })
  },
  showOutput() {
    output.showModal()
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
    second.themeChanged()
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

const help = helpDialog(store)
const message = h("p", { class: "message", role: "alert", hidden: true })
const output = outputDialog(store)
const offline = h("p", { class: "message", role: "status", hidden: true }, "Lost connection to the viewer. Run mpt view again, and this page reconnects automatically.")
const scene = sceneView(store, actions)
const secondStore = new Store<AppState>({ ...EMPTY }, withRange)
const second = sceneView(secondStore, actions, scene.camera)
const texturesChoice = texturesCard(store, actions, (version) =>
  `Block models and textures of Minecraft ${version} can be downloaded from Mojang's servers into your cache folder, about 43 MB.`)
const empty = h("section", { class: "empty" })
const overview = overviewOf(store, actions)
const tests = sidebar(store, actions, benchSide(store, actions))
const tape = tapeView(store, actions, texturesChoice)
const steps = stepList(store, actions)
const preparing = jobView(store, actions)
const verdict = verdictBar(store, actions, { ofBoth: true })
const panels = tabs(store, actions.setView, [
  ["changes", "Changes", tickPanel(store, actions)],
  ["signals", "Signals", signalsView(store, actions)],
  ["source", "Source", sourceView(store, actions, client.source)],
  ["log", "Log", logView(store, actions)],
  ["servers", "Servers", serversView(store, actions, load)],
  ["network", "Network", networkView(store, actions, client)],
])
const scenes = panesOf(store, actions, scene, second, empty)
const stage = h("div", { class: "test-view" }, testHeader(store, actions), verdict, tape.element, steps, scenes, panels)
const borders = [
  border({
    label: "Width of the steps", name: "steps", line: "standing", area: steps, edge: "end", root: stage,
    least: 150, most: () => stage.clientWidth * 0.65,
  }),
  border({
    label: "Height of the tabs below the scene", name: "tabs", line: "lying", area: panels, edge: "start", root: stage,
    least: 80, most: () => panels.offsetHeight + scenes.offsetHeight - 130,
  }),
]
stage.append(...borders)
const { toggle: toggleFlight } = flight(store, actions, scene, scenes, stage)
document.body.append(...shell(tests.element, h("main", {}, overview, stage, benchMain(store, actions))), help, output, message, offline)

/** The same object as long as the run is the same, or the second scene is measured again with every tick. */
const facing = lastOf((name: string, opened: Opened) => ({ name, opened }))
store.listen((state, changed) => {
  offline.hidden = state.connected
  if (changed("isBench", "view", "opened", "problem", "runs", "test", "runId", "server", "tests", "job", "benchJob", "awaited", "main", "others")) {
    const open = state.runId !== undefined || state.test !== undefined
    overview.hidden = open || state.isBench
    stage.hidden = !open || state.isBench
    if (changed("isBench") || !state.isBench) showScreen(open && !state.isBench ? "detail" : "tests")
    const content = emptyState(state)
    render(empty, content)
    empty.hidden = !content
    stage.classList.toggle("no-scene", content !== undefined)
    stage.classList.toggle("no-tab", content !== undefined && !WITHOUT_RUN.includes(state.view))
    stage.classList.toggle("refused", state.opened !== undefined && isEmpty(state.opened))
    for (const part of [scene.element, tape.element, steps, ...borders]) part.hidden = content !== undefined
    verdict.hidden = content !== undefined
  }
  if (changed("textures")) dress()
  if (changed("beside", "opened", "name", "tick", "part", "selected", "hovered")) {
    const { opened, beside, name, tick, part, selected, hovered } = state
    const other = opened && beside?.opened
    secondStore.set({ opened: other, name: beside?.name, beside: other && facing(name!, opened!), tick: Math.min(tick, other?.lastTick ?? 0), part, selected, hovered })
  }
  if (changed("runId", "test", "view", "tick", "isRecording", "main", "others", "compared", "selected", "opened", "filter", "isBench", "benchId")) keepAddress(state)
  if (changed("test", "isBench")) document.title = state.isBench ? "Benchmarks, MPT" : state.test ? `${state.test.name}, MPT` : "Minecraft Platform Tests"
})

function emptyState(state: AppState): Node | undefined {
  const { opened, problem, runs, test, runId, awaited } = state
  if (!runs) return h("p", { class: "note" }, "Loading runs")
  if (problem) return h("div", {}, h("h2", {}, "This run cannot be shown"), h("p", {}, problem), h("p", { class: "note" }, "The page tries again as soon as the file changes."))
  if (opened) return isEmpty(opened) ? refused(opened.run) : undefined
  if (runId) return h("p", { class: "note" }, "Loading the run")
  if (awaited || isAbout(state)) return preparing
  if (!test) return undefined
  const server = serverShown(state)
  const need = server === undefined ? undefined : needOf(state, server)
  return h("div", {},
    h("h2", {}, server === undefined ? "This test has no run yet" : `This test has not run on ${server} yet`),
    h("p", { class: need?.state === "impossible" ? "problem" : "note" }, need && need.state !== "ready" ? need.text : "Run it to see its scene, tick by tick."),
    h("div", { class: "row" }, runButton(state, actions)))
}

/** Why there is no scene, and where there is one. */
function refused({ test, engine, engineName = engine.engine, outcome, reason }: RunFile): Node {
  const { tests, runs } = store.state
  const { find, engines } = catalog(tests, runs)
  const node = find(test)
  const others = node ? engines.flatMap((name) => latestRun(node, name) ?? []).filter((run) => run.engine !== engineName && hasResult(run)) : []
  return h("div", {},
    h("h2", {}, outcome === "unsupported" ? `This test does not run on ${engineName}` : `This test did not start on ${engineName}`),
    reason !== undefined && h("p", { class: outcome === "unsupported" ? "note" : "problem" }, plainReason(reason)),
    others.length > 0 && h("div", { class: "row" }, others.map(({ id, engine }) => h("button", { "data-key": `instead ${engine}`, "data-run": id, onclick: () => actions.openRun(id) }, `Open on ${engine}`))))
}

/** The run or test and the view that the address shows now. */
let place: string | undefined
/** Browsers refuse many changes in a short time, and playing changes the tick all the time. */
const ADDRESS_RESTS_MS = 250
let saving: ReturnType<typeof setTimeout> | undefined

/** Another test or view is a step in the browser's history, another tick or word in the search is not. */
function keepAddress(state: AppState) {
  const { runs, runId, test, view, isBench, benchId } = state
  if (!runs) return
  const next = isBench ? JSON.stringify(["bench", benchId]) : JSON.stringify([runId ?? test ?? null, view])
  if (place === undefined || place === next) saving ??= setTimeout(() => saveAddress("replaceState"), ADDRESS_RESTS_MS)
  else saveAddress("pushState")
  place = next
}

function saveAddress(how: "pushState" | "replaceState") {
  clearTimeout(saving)
  saving = undefined
  const { runId, test, view, tick, isRecording, compared, main, others, opened, selected, filter, isBench, benchId } = store.state
  history[how](null, "", writeAddress({
    ...(isBench && { bench: benchId ?? "" }),
    filter,
    view,
    isRecording,
    ...(main !== undefined && { main }),
    others,
    ...(compared && { compared }),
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
  const { bench, run, test, view, tick, isRecording, compared, player, block, filter } = readAddress(location.search)
  if (bench !== undefined) {
    place = JSON.stringify(["bench", bench || undefined])
    store.set({ isBench: true, benchId: bench || undefined })
    return void refreshBenches().catch(report)
  }
  store.set({ isBench: false })
  place = JSON.stringify([run ?? test ?? null, view])
  const same = run !== undefined && run === store.state.runId && isRecording === store.state.isRecording
  store.set({ runId: run, server: undefined, awaited: undefined, ...(!same && { test }), view, isRecording, compared, filter, selected: block, ...(tick !== undefined && same && { tick }) })
  if (!same) void show({ tick, player })
})

const KEYS: Record<string, () => void> = {
  ...sceneKeys(store, actions, scene),
  v: toggleFlight,
  j: () => neighbourTest(1),
  k: () => neighbourTest(-1),
  ...Object.fromEntries(VIEWS.map((view, index) => [index + 1, () => actions.setView(view)])),
  r: () => {
    const { test } = store.state
    if (test) actions.run(test, serversToRun(store.state))
  },
  c: () => document.querySelector<HTMLElement>(".side [data-key=compare]")?.click(),
  b: () => {
    const { assets, textures } = store.state
    const isReady = assets?.state === "ready"
    chooseDrawing(isReady, !(isReady && textures), actions)
  },
  t: () => actions.toggleTheme(),
  "/": () => document.querySelector<HTMLInputElement>("#search")?.focus(),
  "?": () => actions.help(),
  ...(["ArrowDown", "ArrowUp"] as const).reduce((keys, key) => ({ ...keys, [key]: () => (store.state.opened ? actions.moveStep(key === "ArrowDown" ? 1 : -1) : tests.focus()) }), {}),
  Escape() {
    actions.close()
    tests.focus()
  },
}

const EVERYWHERE = ["t", "?"]
listenToKeys(KEYS, (key) => help.open || output.open || document.querySelector(":popover-open") !== null || (store.state.isBench && !EVERYWHERE.includes(key)))

if (start.bench) showScreen("detail")

// Somebody who comes back from the editor may have changed the tests.
addEventListener("focus", () => void Promise.all([refreshTests(), refreshAbout()]).catch(report))

client.listen((event) => {
  switch (event.kind) {
    case "runs":
      return void refreshRuns().catch(report)
    case "terrain":
      return void refreshChunks().catch(report)
    case "benches":
      return void (store.state.isBench && refreshBenches().catch(report))
    case "bench":
      store.set({ benchJob: event.job })
      return void (event.job?.status !== "running" && store.state.isBench && refreshBenches().catch(report))
    case "job":
      // With several servers, the next one begins without an end of the last one.
      if (store.state.job?.status === "running" && store.state.job.id !== event.job?.id) {
        endLive()
        void refreshTests().catch(report)
      }
      return store.set({ job: event.job })
    case "job-update": {
      const { update } = event
      if (update.kind === "progress" && update.progress.kind === "step") return followLive(update.progress)
      store.set({ job: store.state.job && advance(store.state.job, update) })
      // Also when it was stopped, so that no half run stays open. A finished one has a file by now.
      if (update.kind === "end") {
        endLive()
        // What was built or downloaded is there now.
        void Promise.all([endWaiting(update.status), refreshTests()]).catch(report)
      }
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
  if (connected) void refreshTests().then(() => Promise.all([refreshRuns(), refreshChunks(), store.state.isBench && refreshBenches()])).catch(report)
})
