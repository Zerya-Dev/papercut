import type { RunFile } from "../../../src/protocol.ts"
import type { Actions } from "../actions.ts"
import { catalog, latestRun, type Run } from "../model/catalog.ts"
import { describeChange } from "../model/block.ts"
import { type Opened, openRun } from "../model/opened.ts"
import { mismatches, signals } from "../model/signal.ts"
import { timeline } from "../model/world.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { axis, lane, laneBox, scrub } from "./lanes.ts"
import { ago, OUTCOME_HELP, show, showDifference, STATE_WORDS, stateMark } from "./words.ts"

const REFERENCE = "expected"

/** The newest run of the open test on each engine, side by side. */
export function enginesView(store: Store, actions: Actions, load: (run: Run) => Promise<RunFile | undefined>): HTMLElement {
  const view = h("div", { class: "engines-view" })
  let everything = false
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
    render(view, columns.length === 0
      ? h("p", { class: "note" }, "This test has no run yet.")
      : [table(columns, actions), signalTable(columns, actions, everything, () => {
        everything = !everything
        void update(store.state)
      })])
  }
  store.listen((state, changed) => {
    if (state.view === "engines" && changed("view", "test", "runs", "tests")) void update(state)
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
    h("thead", {}, h("tr", {}, h("td", {}), columns.map(({ run }) => h("th", { scope: "col" }, run.engine)))),
    h("tbody", {},
      row("Result", ({ run }) => [stateMark(run.outcome), " ", h("b", {}, STATE_WORDS[run.outcome]), h("p", { class: "note" }, OUTCOME_HELP[run.outcome])]),
      row("First difference", ({ run, opened: { difference } }) => difference
        ? [
          h("p", {}, `Tick ${difference.tick}, ${difference.where}`),
          h("p", {}, "expected ", h("code", {}, showDifference(difference).expected)),
          h("p", {}, "got ", h("code", {}, showDifference(difference).actual)),
        ]
        : [run.reason ?? "None"]),
      checks.map((name) => row(name, ({ opened }) => [h("code", {}, show(opened.run.checks.find((check) => check.name === name)?.value))])),
      row("Ticks", ({ opened }) => [String(opened.lastTick)]),
      row("Version", ({ run }) => [`${run.engineVersion}, Minecraft ${run.minecraft}`]),
      row("Ran", ({ run }) => [ago(run.modified)]),
      row("", ({ run }) => [h("button", { "data-key": `open ${run.id}`, onclick: () => {
        actions.openRun(run.id)
        actions.setView("changes")
      } }, "Open the scene")]))))
}

/** For each block one line per engine. The recorded or expected result is the one the others are measured against. */
function signalTable(columns: Column[], actions: Actions, everything: boolean, toggle: () => void): HTMLElement {
  const withResult = columns.filter(({ opened }) => opened.players.length > 0)
  const recorded = withResult.find(({ run }) => run.outcome === "recorded")
  const judged = withResult.find(({ opened }) => opened.expected)
  // A test that only compares its checks has no expected blocks, but an engine that passed shows how they should change.
  const passed = withResult.some(({ run }) => run.outcome === "fail") ? withResult.find(({ run }) => run.outcome === "pass") : undefined
  const reference = recorded ?? (judged ? undefined : passed)
  const lines = [
    ...(!reference && judged ? [{ name: REFERENCE, timeline: judged.opened.expected!, run: judged.run }] : []),
    ...withResult.toSorted((a, b) => Number(b === reference) - Number(a === reference))
      .map(({ run, opened }) => ({ name: run.engine, timeline: timeline(opened.run.scene, opened.run.observed[opened.player] ?? []), run })),
  ]
  if (lines.length === 0) return h("p", { class: "note" }, "No engine got far enough to see blocks change.")
  const hasReference = reference !== undefined || judged !== undefined
  const span = { from: 0, ticks: Math.max(...withResult.map(({ opened }) => opened.lastTick)) + 1 }
  const all = signals(lines.map((line) => line.timeline)).map((signal) => ({
    signal,
    wrong: signal.lines.map((line) => (hasReference ? mismatches(signal.lines[0]!, line, span.ticks - 1) : [])),
  }))
  const different = all.filter(({ wrong }) => wrong.some((ranges) => ranges.length > 0))
  const visible = everything || different.length === 0 ? all : different
  return h("div", { class: "side-by-side", "data-runs": lines.map(({ run }) => run.id).join() },
    h("div", { class: "row-title" },
      h("h3", {}, different.length === 0 ? (lines.length > 1 ? "Every engine did the same" : "Changes in the scene") : `Blocks that differ from ${lines[0]!.name}`),
      different.length > 0 && different.length < all.length && h("button", { "data-key": "everything", "aria-pressed": String(everything), onclick: toggle },
        everything ? "Show only different blocks" : `Show all ${all.length} blocks`)),
    h("div", { class: "comparison" },
      h("div", { class: "corner" }), h("div", {}, axis(span)),
      visible.flatMap(({ signal, wrong }) => [
        h("p", { class: "signal-name" }, h("b", {}, signal.name), " ", h("span", { class: "position" }, signal.key), ` ${signal.property ?? "block"}`),
        ...signal.lines.flatMap((line, index) => {
          const track = h("div", { class: "row", title: line.map(({ tick, state }, step) => step === 0 ? state : `tick ${tick}: ${describeChange(line[step - 1]!.state, state)}`).join("\n") },
            laneBox(span, wrong[index]!, lane(line, span, index === 0 && hasReference ? "expected strong" : "actual strong")))
          scrub(track, () => span, (tick) => {
            actions.openRun(lines[index]!.run.id)
            actions.setView("changes")
            actions.select(signal.key)
            actions.seek(tick)
          })
          return [h("span", { class: "engine" }, lines[index]!.name), track]
        }),
      ])))
}
