import type { BenchFile } from "../../../src/bench/result.ts"
import { duration, FULL, guessWhole, QUICK } from "../../../src/bench/estimate.ts"
import { FEWEST_ROUNDS } from "../../../src/bench/stats.ts"
import type { Actions } from "../actions.ts"
import { type BenchEntry, type BenchJob, ROUNDS, SCENE, titleOf } from "../../shared/bench.ts"
import type { Need } from "../../shared/runner.ts"
import { benchToShow, caveatsOf, type Cell, isGoingOn, type Measure, type Table, tablesOf } from "../model/bench.ts"
import { catalog } from "../model/catalog.ts"
import { durationOf, lastLines } from "../model/job.ts"
import { inOrder, serversToMeasure } from "../model/servers.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { backButton } from "./header.ts"
import { phaseRow } from "./job.ts"
import { showScreen } from "./shell.ts"
import { ago, count, icon, stateMark } from "./words.ts"

const HELP: Record<string, string> = {
  "ticks per second": "A server should do 20. Fewer means that it cannot keep up.",
  "late ticks": "How much later than planned a tick came. 95 of 100 ticks were better than this.",
  "CPU per tick": "The processor time that the server used for one tick.",
  memory: "What the server and its child processes occupy.",
  "click to answer": "From a player's click until that player sees the block change. About 25 ms of it are the wait for the next tick.",
  "slow click": "The same for the slowest clicks: 95 of 100 were faster.",
  start: "From the start of the program until the server says that it is ready.",
  join: "Until a player who joins has the chunks around them.",
}

const allScenes = ({ tests }: AppState): string[] => (tests?.runner ? tests.tests : []).map(({ name }) => name).filter((name) => name.startsWith(SCENE))
export const scenesToMeasure = (state: AppState): string[] => allScenes(state).filter((name, index) => state.benchScenes?.includes(name) ?? index === 0)

const chosenServers = (state: AppState): string[] =>
  serversToMeasure(catalog(state.tests, state.runs).engines, state.benchServers).filter((name) => state.benches?.needs?.[name] && state.benches.needs[name].state !== "impossible")

/** What to measure, what is measured now, and every run so far. */
export function benchSide(store: Store, actions: Actions): HTMLElement {
  const choice = h("section", { class: "runner", "aria-label": "Start a benchmark" })
  const status = h("div", { class: "job-status" })
  const runs = h("div", { class: "bench-runs", role: "group", "aria-label": "Benchmarks" })
  let showsMore = false
  const drawChoice = () => render(choice, choices(store.state, actions, showsMore, () => {
    showsMore = !showsMore
    drawChoice()
  }))
  store.listen((state, changed) => {
    if (!state.isBench) return
    if (changed("isBench", "benches", "tests", "runs", "benchServers", "benchScenes", "benchRounds", "benchJob", "job")) drawChoice()
    if (changed("isBench", "benches", "benchId", "benchJob")) render(runs, runButtons(state, actions))
  })
  everySecond(store, ({ benchJob: job }) => {
    status.hidden = !job
    if (job) render(status, h("p", { class: job.status === "broken" ? "problem" : "note" }, statusOf(job, store.state.benches)), lastLines(job, 1).length > 0 && h("button", { class: "quiet", "data-key": "bench-output", onclick: () => actions.showOutput() }, "Output"))
  })
  return h("div", { class: "bench-side" }, h("div", { class: "tools" }, choice, status), runs)
}

/** The same wherever a benchmark that this page started is in sight. */
export function stopButton({ isStopping }: BenchJob, actions: Actions): HTMLElement {
  return h("button", { "data-key": "bench", "data-run": "stop", disabled: isStopping === true, title: isStopping ? undefined : "Stop the benchmark. Its finished rounds are kept.", onclick: () => actions.stopBench() }, icon("stop"), isStopping ? "Stopping" : "Stop")
}

function everySecond(store: Store, draw: (state: AppState) => void) {
  let clock: ReturnType<typeof setInterval> | undefined
  store.listen((state, changed) => {
    if (!changed("benchJob", "isBench")) return
    clearInterval(clock)
    clock = state.isBench && state.benchJob?.status === "running" ? setInterval(() => draw(store.state), 1000) : undefined
    draw(state)
  })
}

function statusOf({ status, phases, left, message, isStopping, wish, began }: BenchJob, benches: AppState["benches"]): string {
  const last = phases.at(-1)
  if (isStopping) return "Stopping"
  if (status === "running") return `${last ? `${last.name}, ${durationOf(last, Date.now())}` : "Starting"}${left ? `. Still ${left}.` : ""}`
  if (status === "broken") return message ?? "It broke."
  if (status !== "stopped") return "Finished."
  const isKept = wish === "continue" || benches?.runs.some(({ started, played }) => Date.parse(started) >= began && played > 0)
  return isKept ? "Stopped. The rounds that were finished are kept." : "Stopped before the first round was finished, so there is nothing to keep."
}

function choices(state: AppState, actions: Actions, showsMore: boolean, more: () => void): Node[] {
  const { benches, benchJob, benchRounds, job, tests, runs, benchServers } = state
  if (!benches) return [h("p", { class: "note" }, "Loading benchmarks")]
  const { needs } = benches
  if (!needs) return [h("p", { class: "note" }, "This viewer only shows finished benchmarks. Start it with mpt view to measure from here.")]
  const engines = inOrder(catalog(tests, runs).engines)
  const chosen = serversToMeasure(engines, benchServers)
  const on = engines.filter((name) => chosen.includes(name))
  const off = engines.filter((name) => !on.includes(name))
  const [wanted, scenes] = [chosenServers(state), scenesToMeasure(state)]
  const isRunning = benchJob?.status === "running"
  const canStart = wanted.length > 1 && scenes.length > 0
  const note = wanted.length < 2 ? "Tick two servers that can run, to compare them."
    : scenes.length === 0 ? "Tick a scene."
    : `Takes ${duration(guessWhole({ ...QUICK, rounds: benchRounds }, wanted.length, scenes.length))}. Leave the machine alone meanwhile${job?.status === "running" ? ". It begins when the tests have ended" : ""}.`
  const list = (names: readonly string[], isOn: boolean) => names.map((name) => serverRow(name, isOn, needs[name], actions))
  return [
    h("ul", { class: "servers", "aria-label": "Servers" }, list(on, true), showsMore && list(off, false)),
    off.length > 0 && h("button", { class: "quiet more", "data-key": "more", "aria-expanded": String(showsMore), onclick: more }, showsMore ? "Fewer servers" : `More servers (${off.length})`),
    h("ul", { class: "servers", "aria-label": "Scenes" }, allScenes(state).map((name) => h("li", {}, h("label", {},
      h("input", { type: "checkbox", "data-key": `scene ${name}`, checked: scenes.includes(name), onchange: () => actions.switchScene(name) }), h("span", { class: "one-line" }, titleOf(name)))))),
    h("div", { class: "row" },
      h("span", {}, "Rounds"),
      h("div", { class: "switch", role: "group", "aria-label": "Rounds" }, ROUNDS.map((rounds) =>
        h("button", { "data-key": `rounds ${rounds}`, "aria-pressed": String(rounds === benchRounds), onclick: () => actions.setRounds(rounds) }, rounds))),
      h("span", { class: "note" }, benchRounds < FEWEST_ROUNDS ? "Numbers only" : "Says which is better")),
    h("div", { class: "row" },
      isRunning
        ? stopButton(benchJob, actions)
        : h("button", { "data-key": "bench", "data-run": [benchRounds, ...wanted, ...scenes].join(), disabled: !canStart, onclick: () => actions.startBench({ engines: wanted, scenes, rounds: benchRounds }) }, icon("play"), "Measure"),
      !isRunning && h("span", { class: "note" }, note)),
  ].filter((node) => node instanceof Node)
}

function serverRow(name: string, isOn: boolean, need: Need | undefined, actions: Actions): HTMLElement {
  return h("li", {}, h("label", { title: need?.text ?? "" },
    h("input", { type: "checkbox", "data-key": `on ${name}`, checked: isOn, onchange: () => actions.switchBenchServer(name) }),
    h("span", { class: "name" }, name),
    need && need.state !== "ready" && h("span", { class: `note one-line${need.state === "impossible" ? " problem" : ""}` }, need.text)))
}

function runButtons(state: AppState, actions: Actions): Node[] {
  const { benches, benchId, benchJob } = state
  const open = benchToShow(benches, benchId)
  if (benches?.runs.length === 0) return [h("p", { class: "note panel" }, "Nothing was measured yet.")]
  return (benches?.runs ?? []).map((run) => h("button", { class: "bench-run", "data-key": `bench ${run.id}`, "aria-current": String(run === open), onclick: () => actions.openBench(run.id) },
    h("span", {}, run.engines.join(", ")),
    h("span", { class: "note" }, isGoingOn(run, benchJob, benches) ? "now" : ago(Date.parse(run.started))),
    h("span", { class: "note" }, `${run.mode}, ${run.scenes.length > 0 ? count(run.scenes.length, "scene") : "no scene yet"}${run.isEnded ? "" : `, ${run.played} of ${run.rounds} rounds`}`)))
}

/** The numbers of one benchmark. They fill in with each round. */
export function benchMain(store: Store, actions: Actions): HTMLElement {
  const progress = h("section", { class: "job", hidden: true })
  const results = h("div", { class: "bench-results" })
  const view = h("div", { class: "overview bench", hidden: true }, progress, results)
  store.listen((state, changed) => {
    if (changed("isBench")) view.hidden = !state.isBench
    if (!state.isBench || !changed("isBench", "benches", "benchId", "benchJob", "bench", "benchServers", "benchScenes", "tests")) return
    const entry = benchToShow(state.benches, state.benchId)
    render(results, resultsOf(state, entry, actions))
  })
  everySecond(store, (state) => {
    const { benchJob: job, benches, benchId } = state
    const isOpen = isGoingOn(benchToShow(benches, benchId), job, benches)
    progress.hidden = !job || benchId !== undefined || (job.status === "running" ? isOpen : job.status !== "broken")
    // Old numbers would look like the new ones.
    results.hidden = !progress.hidden && job?.status === "running"
    if (progress.hidden || !job) return
    const lines = lastLines(job, 4)
    render(progress,
      h("div", { class: "row" }, h("h2", {}, job.status === "running" ? "Getting ready to measure" : "Nothing was measured"), job.status === "running" && stopButton(job, actions)),
      h("ol", { class: "phases" }, job.phases.map((phase, index, all) => phaseRow(phase, index === all.length - 1 ? job.status : "done"))),
      job.message !== undefined && h("p", { class: "problem", role: "alert" }, job.message),
      lines.length > 0 && h("pre", { class: "tail" }, lines.join("\n")))
  })
  return view
}

function resultsOf(state: AppState, entry: BenchEntry | undefined, actions: Actions): Node[] {
  const { benches, benchId, bench, benchJob } = state
  if (!benches) return []
  if (!entry) return [benchId === undefined ? h("p", { class: "note" }, "Choose the servers and scenes on the left. The numbers appear here round by round.") : h("p", {}, "This benchmark is not in the folder any more.")]
  if (bench?.id !== entry.id) return [h("p", { class: "note" }, "Loading the benchmark")]
  const { file } = bench
  const isRunning = isGoingOn(entry, benchJob, benches)
  const canGoOn = entry.isNext && !isRunning && benches.needs !== undefined && benchJob?.status !== "running"
  const caveats = caveatsOf(file, isRunning)
  return [
    h("header", { class: "bench-head" },
      backButton(() => showScreen("tests")),
      h("h2", {}, file.engines.map(({ name }) => name).join(", ")),
      h("p", { class: "note" }, [
        new Date(file.started).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }),
        `${file.mode} run`, `${file.played} of ${file.rounds} rounds`, `${file.machine.processor}, ${file.machine.cores} cores`,
      ].join(" · ")),
      isRunning && benchJob?.status === "running" && stopButton(benchJob, actions),
      canGoOn && h("button", { "data-key": "continue", title: "It goes on only while the servers and scenes are still the same", onclick: () => actions.startBench("continue") }, icon("play"), `Go on with round ${file.played + 1}`)),
    ...(isRunning && benchJob?.status !== "running" ? [h("p", {}, "This benchmark runs in a terminal. Press Ctrl+C there to stop it. Its finished rounds are kept.")] : []),
    ...(caveats.length > 0 ? [h("ul", { class: "caveats" }, caveats.map(({ text, isProblem }) => h("li", { class: isProblem ? "problem" : "note" }, text)))] : []),
    ...(file.played === 0 ? [h("p", { class: "note" }, "No round is finished yet.")] : tablesOf(file).map((table) => tableOf(table, file))),
    fullCommand(state),
  ]
}

function tableOf({ title, players, problems, measures }: Table, { engines, calm }: BenchFile): HTMLElement {
  const hasVerdicts = measures.some(({ verdicts }) => verdicts.some(({ text }) => text !== ""))
  return h("section", {},
    h("h2", {}, title, players !== undefined && h("small", {}, ` ${count(players, "player")}`)),
    problems.map((problem) => h("p", { class: "problem" }, problem)),
    h("div", { class: "scroll" }, h("table", { class: `measures${calm ? "" : " void"}` },
      h("thead", {}, h("tr", {}, h("td", {}), engines.map(({ name, version }) => h("th", { scope: "col", title: version }, name)), h("th", { scope: "col" }, hasVerdicts && `Compared with ${engines[0]!.name}`))),
      h("tbody", {}, measures.map(measureRow)))))
}

function measureRow({ name, unit, digits, cells, verdicts }: Measure): HTMLElement {
  const most = Math.max(...cells.flatMap(({ readings }) => readings.map(({ value }) => value)), Number.MIN_VALUE)
  const isBest = (engine: string) => verdicts.some((verdict) => (verdict.engine === engine ? verdict.kind === "better" : verdict.kind === "worse" && cells[0]!.engine === engine))
  return h("tr", {},
    h("th", { scope: "row", title: HELP[name] }, name),
    cells.map((cell) => h("td", { class: isBest(cell.engine) ? "best" : "" }, cell.middle === undefined ? "–" : [
      h("b", {}, cell.middle.toFixed(digits)), unit && h("small", {}, ` ${unit}`), spread(cell, most, digits, unit),
    ])),
    h("td", {}, verdicts.map(({ engine, kind, text, change }) => h("p", { class: `verdict-of-measure ${kind}`, title: change ? `${change} (99 % sure)` : undefined },
      kind === "better" || kind === "worse" ? stateMark("pass", "Better") : "", verdicts.length > 1 && kind !== "better" && kind !== "worse" ? `${engine}: ${text}` : text,
      change && kind !== "same" && h("small", {}, ` ${kind === "better" ? change.slice(engine.length + 1).split(",")[0] : change.split(",")[0]}`)))))
}

/** One point for each round, from zero to the highest value of all servers in this row. */
function spread({ readings }: Cell, most: number, digits: number, unit: string): HTMLElement {
  const values = readings.map(({ value }) => value)
  const range = `${Math.min(...values).toFixed(digits)} to ${Math.max(...values).toFixed(digits)}${unit && ` ${unit}`}`
  return h("div", { class: "spread", role: "img", "aria-label": `Rounds from ${range}`, title: `${count(readings.length, "round")}, ${range}` },
    readings.map(({ value, isLeftOut }) => h("i", { class: isLeftOut ? "left-out" : "", style: `left: ${((value / most) * 100).toFixed(2)}%` })))
}

function fullCommand(state: AppState): HTMLElement {
  const [servers, scenes] = [chosenServers(state), scenesToMeasure(state)]
  const only = scenes.length === 1 && allScenes(state).length > 1 ? ` -t "${titleOf(scenes[0]!)}"` : ""
  const command = `just mpt-bench speed --full${servers.map((name) => ` -e ${name}`).join("")}${only}`
  const hours = duration(guessWhole(FULL, servers.length, only ? 1 : allScenes(state).length))
  return h("details", { class: "full-bench", "data-key": "full" },
    h("summary", {}, "For numbers to publish"),
    h("p", { class: "note" }, `A full run has ${FULL.rounds} rounds, sees differences of ${FULL.least * 100} % and warms every server up first. It takes ${hours}, on a machine that does nothing else. Start it in a terminal, and it appears here:`),
    h("div", { class: "row" }, h("code", {}, command), h("button", { "data-key": "copy", "data-command": command, onclick: (event: MouseEvent) => {
      const button = event.currentTarget as HTMLButtonElement
      void navigator.clipboard.writeText(command).then(() => (button.textContent = "Copied"))
    } }, "Copy")))
}
