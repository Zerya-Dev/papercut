import type { Action, Event, Operation } from "../../../src/protocol.ts"
import type { SceneActions } from "../actions.ts"
import { blockName, describeChange, parseBlock } from "../model/block.ts"
import { blockBefore, type Opened } from "../model/opened.ts"
import { describeProbe } from "../model/probe.ts"
import { comparedChanges } from "../model/steps.ts"
import { AIR, byPosition, compareEvents, effectTick, type JudgedEvent, keyOf, stateAt, type Timeline } from "../model/world.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { count, show } from "./words.ts"

type BlockEvent = Extract<Event, { kind: "block" }>

const MOST_ROWS = 60

/** What was done and what was seen in the current tick. A tick is shown as a whole, because the order inside it has no meaning. */
export function tickPanel(store: Store, actions: SceneActions): HTMLElement {
  const panel = h("div", { class: "tick-panel" })
  store.listen((state, changed) => {
    if (state.view === "changes" && changed("opened", "tick", "side", "selected", "view")) render(panel, state.opened && content(state, state.opened, actions))
  })
  return panel
}

function content({ tick, side, selected }: AppState, opened: Opened, actions: SceneActions): Node[] {
  const { run, player, actual, expected } = opened
  const operations = run.operations.filter((operation) => shownAt(operation, opened) === tick)
  const checks = run.checks.filter((check) => check.tick === tick)
  const probes = (run.probes?.[player] ?? []).filter((probe) => probe.tick === tick)
  const [events, elsewhere] = judged(opened, tick, side)
  const shown = side === "actual" || !expected ? actual : expected
  const seen = side === "actual" ? `${player || "No player"} saw` : `Expected for ${player}`
  return [
    selected !== undefined && selection(selected, opened, tick, side, actions),
    operations.length > 0 && group("Actions before this tick", operations.map((operation) => h("li", {}, describeOperation(operation, opened)))),
    group(seen, eventRows(events, shown, opened, tick, actions, side === "actual" ? "not expected" : "not seen"), "Nothing changed."),
    elsewhere.length > 0 && group(side === "actual" ? "Expected, but not seen" : "Seen, but not expected",
      eventRows(elsewhere, side === "actual" ? expected! : actual, opened, tick, actions), undefined, "problem"),
    probes.length > 0 && group(`Other things ${player} saw`, [
      ...probes.slice(0, MOST_ROWS).map((probe) => h("li", {}, describeProbe(probe))),
      ...(probes.length > MOST_ROWS ? [h("li", { class: "note" }, `and ${count(probes.length - MOST_ROWS, "more")}`)] : []),
    ]),
    checks.length > 0 && group("Checked by the test", checks.map(({ name, value }) => {
      const wanted = run.comparison?.expectedChecks?.find((check) => check.name === name)
      const same = !wanted || JSON.stringify(wanted.value) === JSON.stringify(value)
      return h("li", {}, `${name}: `, h("code", {}, show(value)), " ", !same && h("span", { class: "tag" }, `expected ${show(wanted.value)}`))
    })),
  ].filter((node) => node instanceof Node)
}

/** The events of the chosen side, and those that only the other side has. */
function judged({ actual, expected }: Opened, tick: number, side: AppState["side"]): [JudgedEvent[], JudgedEvent[]] {
  const seen = actual.events.get(tick) ?? []
  if (!expected || tick === 0) return [seen.map((event) => ({ event, verdict: "same" as const })), []]
  const wrong = new Set(comparedChanges(actual, expected, tick).filter(({ equal }) => !equal).map(({ key }) => key))
  // Messages and blocks that are only sent again are not compared.
  const all = compareEvents(expected.events.get(tick) ?? [], seen).map((entry): JudgedEvent =>
    (entry.verdict === "extra" && !(entry.event.kind === "block" && wrong.has(keyOf(entry.event.pos))) ? { ...entry, verdict: "same" } : entry))
  const other = side === "actual" ? "missing" : "extra"
  return [all.filter(({ verdict }) => verdict !== other), all.filter(({ verdict }) => verdict === other)]
}

function eventRows(events: JudgedEvent[], timeline: Timeline, opened: Opened, tick: number, actions: SceneActions, tag?: string): Node[] {
  const blocks = events.filter((entry): entry is JudgedEvent & { event: BlockEvent } => entry.event.kind === "block")
  const others = events.filter(({ event }) => event.kind !== "block")
  if (tick === 0) {
    return [
      ...others.map(({ event }) => h("li", {}, describeEvent(event))),
      ...(blocks.length > 0 ? [h("li", { class: "note" }, `${count(blocks.length, "block")} of an earlier test cleared away.`)] : []),
    ]
  }
  const rows = blocks.map(({ event, verdict }) => {
    const key = keyOf(event.pos)
    return { event, verdict, key, before: stateAt(timeline, key, tick - 1) }
  })
  const quiet = rows.filter(({ event, verdict, before }) => verdict === "same" && event.state === before)
  const loud = rows.filter((row) => !quiet.includes(row)).sort((a, b) => byPosition(a.key, b.key))
  const placed = tick === 1 ? quiet.filter(({ key, event }) => stateAt(opened.actual, key, 0) === event.state).length : 0
  return [
    ...others.map(({ event, verdict }) => h("li", {}, describeEvent(event), tag !== undefined && verdict !== "same" && h("span", { class: "tag" }, tag))),
    ...loud.slice(0, MOST_ROWS).map(({ event, verdict, key, before }) =>
      h("li", {}, h("button", { class: "event", "data-key": `event ${key}`, title: event.state, onclick: () => actions.select(key) },
        blockTitle(event.state === AIR ? before : event.state, key),
        h("code", {}, describeChange(before, event.state)),
        tag !== undefined && verdict !== "same" && h("span", { class: "tag" }, tag)))),
    ...(loud.length > MOST_ROWS ? [h("li", { class: "note" }, `and ${count(loud.length - MOST_ROWS, "more block")}`)] : []),
    ...(placed > 0 ? [h("li", { class: "note" }, `The scene arrived, ${count(placed, "block")}.`)] : []),
    ...(quiet.length > placed ? [h("li", { class: "note" }, `${count(quiet.length - placed, "block")} sent again without a change.`)] : []),
  ]
}

function group(title: string, rows: Node[], empty?: string, className?: string): HTMLElement {
  return h("div", { class: className ? `group ${className}` : "group" },
    h("h3", {}, title), rows.length > 0 ? h("ul", {}, rows) : h("p", { class: "note" }, empty))
}

function selection(key: string, { actual, expected }: Opened, tick: number, side: AppState["side"], actions: SceneActions): HTMLElement {
  const seen = stateAt(actual, key, tick)
  const wanted = expected ? stateAt(expected, key, tick) : seen
  const [shown, other] = side === "expected" ? [wanted, seen] : [seen, wanted]
  return h("div", { class: "group selection" },
    h("h3", {}, blockTitle(shown, key), h("button", { class: "quiet", "data-key": "unselect", onclick: () => actions.select(undefined) }, "Close")),
    h("dl", {}, Object.entries(parseBlock(shown).props).flatMap(([name, value]) => [h("dt", {}, name), h("dd", {}, value)])),
    shown !== other && h("p", { class: "problem" }, side === "expected" ? "Seen instead: " : "Expected: ", h("code", {}, other)))
}

function blockTitle(state: string, key: string): HTMLElement {
  return h("span", { class: "block" }, blockName(state), " ", h("span", { class: "position" }, key))
}

function shownAt(operation: Operation, { run }: Opened): number | undefined {
  if (operation.kind !== "step") return effectTick(operation, run)
  return operation.until && operation.tick + operation.ticks
}

export function describeOperation(operation: Operation, opened: Opened): string {
  switch (operation.kind) {
    case "join":
      return `${operation.player} joined`
    case "leave":
      return `${operation.player} left`
    case "step": {
      const wanted = operation.until?.blocks.map(({ pos, state }) => `${state} at ${keyOf(pos)}`).join(" and ")
      return `The test waited ${count(operation.ticks, "tick")} for ${wanted}`
    }
    case "spawn":
      return `The test put ${operation.type} at ${operation.pos.join(" ")}${operation.data === undefined ? "" : ` with ${operation.data}`}`
    case "give":
      return `The test gave ${operation.count} ${operation.item} to ${operation.player}, into ${operation.slot}`
    case "restart":
      return "The server restarted"
    case "act":
      return `${operation.player} ${describeAction(operation.action, operation.tick, opened)}`
    default:
      return JSON.stringify(operation)
  }
}

function describeAction(action: Action, tick: number, opened: Opened): string {
  switch (action.kind) {
    case "use":
      return `used ${blockName(blockBefore(opened, action.pos, tick))} at ${keyOf(action.pos)}, ${action.face} side`
    case "break":
      return `broke ${blockName(blockBefore(opened, action.pos, tick))} at ${keyOf(action.pos)}`
    case "move":
      return `moved to ${action.to.join(" ")}`
    case "hold":
      return `took ${action.count} ${action.item}`
    case "select":
      return `selected slot ${action.slot + 1}`
    case "use-ahead":
      return "clicked ahead"
    case "command":
      return `ran /${action.text}`
    case "attack":
      return `hit ${action.entity}`
    case "interact":
      return `used ${action.entity}`
    case "click":
      return `clicked slot ${action.slot} of ${action.window}, ${action.input} ${action.button}`
    case "close":
      return `closed ${action.window}`
    default:
      return JSON.stringify(action)
  }
}

function describeEvent(event: Event): string {
  if (event.kind === "message") return `Message: ${event.text}`
  if (event.kind === "disconnect") return `Disconnected: ${event.reason}`
  return JSON.stringify(event)
}
