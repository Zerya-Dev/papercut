import type { SceneActions } from "../actions.ts"
import { blockName, contrast, describeChange } from "../model/block.ts"
import type { Opened } from "../model/opened.ts"
import { comparedChanges } from "../model/steps.ts"
import { AIR, effectTick } from "../model/world.ts"
import type { AppState, Store, View } from "../state.ts"
import { h, render } from "./dom.ts"
import { describeOperation } from "./tick-panel.ts"
import { show, STATE_WORDS } from "./words.ts"

/** One panel at a time below the timeline. */
export function tabs(store: Store, setView: (view: View) => void, panels: [View, string, HTMLElement][]): HTMLElement {
  const bar = h("div", { class: "tab-bar", role: "tablist" }, panels.map(([view, name], index) =>
    h("button", { role: "tab", "data-key": `view ${view}`, title: `${name} (${index + 1})`, onclick: () => setView(view) }, name)))
  store.listen(({ view }, changed) => {
    if (!changed("view")) return
    const chosen = panels.some(([id]) => id === view) ? view : panels[0]![0]
    panels.forEach(([id, , panel], index) => {
      panel.hidden = id !== chosen
      bar.children[index]!.setAttribute("aria-selected", String(id === chosen))
    })
    // A phone has no room for all of them.
    requestAnimationFrame(() => {
      const { offsetLeft, offsetWidth } = bar.children[panels.findIndex(([id]) => id === chosen)] as HTMLElement
      const [from, to] = [offsetLeft - bar.offsetLeft, offsetLeft - bar.offsetLeft + offsetWidth]
      if (from < bar.scrollLeft) bar.scrollLeft = from
      else if (to > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = to - bar.clientWidth
    })
  })
  return h("section", { class: "tabs" }, bar, h("div", { class: "tab-body" }, panels.map(([, , panel]) => panel)))
}

const MOST_ROWS = 400

/** Everything that should have been seen, next to what was seen. */
export function expectedView(store: Store, actions: SceneActions): HTMLElement {
  const view = h("div", { class: "panel" })
  store.listen(({ opened, tick, view: open }, changed) => {
    if (open !== "expected" || !changed("opened", "tick", "view")) return
    render(view, opened && expectedRows(opened, tick, actions))
  })
  return view
}

function expectedRows({ run, actual, expected }: Opened, now: number, actions: SceneActions): Node {
  const checks = run.comparison?.expectedChecks ?? []
  if (!expected && checks.length === 0) return h("p", { class: "note" }, "There is no expected result to compare with.")
  const rows = expected ? [...new Set([...expected.changeTicks, ...actual.changeTicks])].sort((a, b) => a - b)
    .flatMap((tick) => comparedChanges(actual, expected, tick).map((change) => ({ ...change, tick }))) : []
  const line = (tick: number, where: string, wrong: boolean, wanted: string, got: string, key?: string) => {
    const sides = wrong && wanted && got ? contrast(wanted, got) : { expected: wanted, actual: got }
    return h("tr", { class: `${wrong ? "wrong" : ""}${tick === now ? " now" : ""}`, "data-key": `expected ${tick} ${where}`, onclick: () => {
      actions.seek(tick)
      if (key) actions.select(key)
    } }, h("td", { class: "number" }, tick), h("td", { class: "position" }, where), h("td", {}, h("code", {}, sides.expected || "no change")), h("td", {}, h("code", {}, wrong ? sides.actual || "no change" : "same")))
  }
  return h("table", { class: "lines-table" },
    h("thead", {}, h("tr", {}, ["Tick", "Where", "Expected", "Got"].map((name) => h("th", { scope: "col" }, name)))),
    h("tbody", {},
      checks.map(({ name, value }) => {
        const found = run.checks.find((check) => check.name === name)
        const same = found && JSON.stringify(found.value) === JSON.stringify(value)
        return line(found?.tick ?? run.lastTick, name, !same, show(value), found ? show(found.value) : "nothing")
      }),
      rows.slice(0, MOST_ROWS).map(({ tick, key, equal, before, expected: wanted, actual: got }) =>
        line(tick, key, !equal, equal ? `${blockName(before === AIR ? wanted! : before)} ${describeChange(before, wanted!)}` : (wanted ?? ""), got ?? "", key))))
}

/** What the test did and what the server said, in order. */
export function logView(store: Store, actions: SceneActions): HTMLElement {
  const view = h("div", { class: "panel" })
  store.listen(({ opened, tick, view: open }, changed) => {
    if (open === "log" && changed("opened", "tick", "view")) render(view, opened && logRows(opened, tick, actions))
  })
  return view
}

function logRows(opened: Opened, now: AppState["tick"], actions: SceneActions): Node {
  const { run, actual } = opened
  const blocks = [...Map.groupBy(run.scene, ({ state }) => blockName(state))].map(([name, all]) => (all.length > 1 ? `${all.length} ${name}` : name))
  const lines = [
    { tick: 0, kind: "scene", text: blocks.join(", ") || "nothing" },
    ...run.operations.map((operation) => operation.kind === "step"
      ? { tick: operation.tick + operation.ticks, kind: "step", text: operation.until ? describeOperation(operation, opened) : `${operation.ticks} ticks` }
      : { tick: effectTick(operation, run), kind: "do", text: describeOperation(operation, opened) }),
    ...[...actual.events].flatMap(([tick, events]) => events.flatMap((event) => (event.kind === "block" ? [] : [{ tick, kind: event.kind, text: event.kind === "message" ? event.text : event.reason }]))),
    ...run.checks.map(({ tick, name, value }) => ({ tick, kind: "check", text: `${name}: ${show(value)}` })),
  ].map((line, index) => ({ ...line, index })).sort((a, b) => a.tick - b.tick || a.index - b.index)
  return h("table", { class: "lines-table log" }, h("tbody", {},
    lines.map(({ tick, kind, text, index }) => h("tr", { "data-key": `log ${index}`, class: tick === now ? "now" : "", onclick: () => actions.seek(tick) },
      h("td", { class: "number" }, tick), h("td", { class: "position" }, kind), h("td", {}, text))),
    h("tr", { class: run.outcome === "pass" ? "" : "end" }, h("td", { class: "number" }, run.lastTick), h("td", { class: "position" }, "end"), h("td", {}, `${STATE_WORDS[run.outcome]}${run.reason ? `: ${run.reason}` : ""}`))))
}
