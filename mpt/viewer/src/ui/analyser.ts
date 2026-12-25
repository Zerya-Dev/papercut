import type { SceneActions } from "../actions.ts"
import type { Opened } from "../model/opened.ts"
import type { Signal } from "../model/signal.ts"
import { effectTick, jump, windowFrom, windowWidth } from "../model/world.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { axis, lane, laneBox, scrub, type Span } from "./lanes.ts"
import { describeOperation } from "./tick-panel.ts"
import { icon } from "./words.ts"

const SPEEDS = [2, 5, 10, 20]
const MOST_LANES = 300

/** Every block that changes is a signal, like on a logic analyser. */
export function signalsView(store: Store, actions: SceneActions): HTMLElement {
  const legend = h("div", { class: "corner" })
  const labels = h("div", { class: "labels" })
  const lanes = h("div", { class: "lanes" })
  const head = h("div", { class: "playhead" })
  const top = h("div", { class: "top" })
  const track = h("div", { class: "track" }, top, lanes, head)
  let span: Span = { from: 0, ticks: 1 }
  scrub(track, () => span, actions.seek)
  const body = h("div", { class: "signals" }, legend, labels, track)

  store.listen((state, changed) => {
    const { opened, tick, selected, side, view } = state
    if (!opened || view !== "signals") return
    const isNew = changed("opened", "side", "view")
    const from = windowFrom(span.from, tick, opened.lastTick)
    const moved = from !== span.from
    if (isNew || moved) {
      span = { from, ticks: windowWidth(opened.lastTick) }
      track.style.setProperty("--ticks", String(span.ticks))
      top.replaceChildren(axis(span), marks(opened, span))
      const inside = opened.signals.filter((signal) => changesIn(signal, span))
      lanes.replaceChildren(...inside.slice(0, MOST_LANES).map((signal) => row(opened, signal, span, side)))
      render(labels, inside.slice(0, MOST_LANES).map(({ key, name, property }) =>
        h("button", {
          class: "label",
          "data-key": `signal ${key}`,
          "data-block": key,
          title: `${name} at ${key}`,
          onclick: () => actions.select(store.state.selected === key ? undefined : key),
          onpointerenter: () => actions.hover(key),
          onpointerleave: () => actions.hover(undefined),
        }, h("span", { class: "name" }, name), h("span", { class: "position" }, key), h("span", { class: "property" }, property ?? "block"))),
      inside.length === 0 && h("p", { class: "note" }, opened.signals.length === 0 ? "No block changed." : `No block changed in ticks ${from} to ${from + span.ticks - 1}.`),
      inside.length > MOST_LANES && h("p", { class: "note" }, `The first ${MOST_LANES} of ${inside.length} blocks.`))
    }
    if (isNew || changed("tick")) {
      head.style.setProperty("--tick", String(tick - span.from))
    }
    if (isNew || changed("selected") || moved) {
      for (const element of body.querySelectorAll<HTMLElement>("[data-block]")) {
        const chosen = element.dataset.block === selected
        element.classList.toggle("selected", chosen)
        if (chosen && element.classList.contains("label")) element.scrollIntoView({ block: "nearest" })
      }
    }
    if (isNew) {
      render(legend, opened.expected && h("p", { class: "lines" }, h("span", { class: side === "actual" ? "key strong" : "key" }, "actual"), h("span", { class: side === "expected" ? "key wanted strong" : "key wanted" }, "expected")))
    }
  })
  return body
}

/** Play, pause and single ticks. */
export function transport(store: Store, actions: SceneActions): HTMLElement {
  const bar = h("div", { class: "transport" })
  store.listen((state, changed) => {
    if (state.opened && changed("opened", "tick", "playing", "speed", "growing")) render(bar, controls(state, state.opened, store, actions))
  })
  return bar
}

function controls({ tick, playing, speed, growing }: AppState, opened: Opened, store: Store, actions: SceneActions): Node[] {
  const { lastTick, stops, players, player } = opened
  const button = (key: string, label: string, name: Parameters<typeof icon>[0], enabled: boolean, onclick: () => void) =>
    h("button", { "data-key": key, title: label, "aria-label": label, disabled: !enabled, onclick }, icon(name))
  const speeds = h("select", { "data-key": "speed", "aria-label": "Speed", onchange: () => actions.setSpeed(Number(speeds.value)) },
    SPEEDS.map((value) => h("option", { value, selected: value === speed }, value === 20 ? "20 ticks/s, as in the game" : `${value} ticks/s`)))
  const watchers = players.length > 1 && h("select", { "data-key": "player", "aria-label": "Seen by", onchange: (event: Event) => actions.setPlayer((event.target as HTMLSelectElement).value) },
    players.map((name) => h("option", { value: name, selected: name === player }, `Seen by ${name}`)))
  return [
    h("div", { class: "buttons", role: "group", "aria-label": "Move through ticks" },
      button("jump-back", "Previous change (Shift + Left)", "previousChange", jump(stops, tick, -1) !== undefined, () => actions.jump(-1)),
      button("back", "One tick back (Left)", "previous", tick > 0, () => actions.seek(store.state.tick - 1)),
      button("play", playing ? "Pause (Space)" : "Play (Space)", playing ? "pause" : "play", lastTick > 0, () => actions.play(!playing)),
      button("forward", "One tick forward (Right)", "next", tick < lastTick, () => actions.seek(store.state.tick + 1)),
      button("jump-forward", "Next change (Shift + Right)", "nextChange", jump(stops, tick, 1) !== undefined, () => actions.jump(1))),
    h("p", { class: "tick" }, "Tick ", h("b", {}, tick), ` of ${lastTick}`),
    growing && (tick === lastTick
      ? h("p", { class: "live" }, "Live")
      : h("button", { "data-key": "latest", title: "Go to the latest tick (End)", onclick: () => actions.seek(store.state.opened?.lastTick ?? 0) }, "Follow live")),
    speeds,
    watchers,
  ].filter((node) => node instanceof Node)
}

/** In a long run only the blocks that change in the visible ticks are worth a line. */
function changesIn({ lines }: Signal, { from, ticks }: Span): boolean {
  return lines.some((line) => line.slice(1).some(({ tick }) => tick >= from && tick < from + ticks)) || new Set(lines.map(([first]) => first?.state)).size > 1
}

function row(opened: Opened, { key, lines: [actual, expected] }: Signal, span: Span, side: AppState["side"]): HTMLElement {
  const paths = [
    expected && lane(expected, span, side === "expected" ? "expected strong" : "expected"),
    lane(actual!, span, side === "actual" ? "actual strong" : "actual"),
  ].filter((path) => path !== undefined)
  return h("div", { class: "row", "data-block": key }, laneBox(span, opened.wrong.get(key) ?? [], ...(side === "expected" ? paths.reverse() : paths)))
}

/** Things that are not blocks: what was done, said and checked. */
function marks(opened: Opened, { from, ticks }: Span): HTMLElement {
  const { run, actual, difference } = opened
  const at = (tick: number, className: string, title: string) =>
    tick >= from && tick < from + ticks && h("i", { class: className, title: `Tick ${tick}: ${title}`, style: `left: ${((tick - from + 0.5) / ticks) * 100}%` })
  const messages = [...actual.events.values()].flat().filter((event) => event.kind !== "block")
  return h("div", { class: "marks" },
    run.operations.filter((operation) => operation.kind !== "step").map((operation) => at(effectTick(operation, run), "did", describeOperation(operation, opened))),
    messages.map((event) => at(event.tick, "said", event.kind === "message" ? event.text : event.reason)),
    run.checks.map((check) => at(check.tick, "checked", `checked ${check.name}`)),
    difference && at(difference.tick, "difference", "first difference"))
}
