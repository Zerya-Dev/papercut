import type { SceneActions, TextureActions } from "../actions.ts"
import type { Outcome } from "../../../src/protocol.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { OUTCOME_HELP, showDifference, STATE_WORDS } from "./words.ts"

const BAD: Outcome[] = ["fail", "error", "setup-failed"]

/** The first difference, or why there is nothing to compare. */
export function verdictBar(store: Store, actions: SceneActions): HTMLElement {
  const bar = h("div", { class: "verdict" })
  store.listen((state, changed) => {
    if (changed("opened", "side", "tick", "before", "live")) render(bar, state.opened && verdict(state, actions))
  })
  return bar
}

function verdict({ opened, side, tick, before, live }: AppState, actions: SceneActions): Node[] {
  const { run, expected, difference } = opened!
  const sides = difference && showDifference(difference)
  const button = (value: AppState["side"], text: string) =>
    h("button", { "data-key": `side ${value}`, "aria-pressed": String(side === value), title: "Switch (E)", onclick: () => actions.setSide(value) }, text)
  return [
    difference && sides
      ? h("p", { class: "text failed", title: `Tick ${difference.tick}, ${difference.where}: expected ${sides.expected}, got ${sides.actual}` },
        `First difference at tick ${difference.tick}, ${difference.where}: expected `, h("code", {}, sides.expected), ", got ", h("code", {}, sides.actual))
      : live ? h("p", { class: "text live" }, `Running, ${run.lastTick === 0 ? "placing the scene" : `tick ${run.lastTick} is done`}`)
      : h("p", { class: BAD.includes(run.outcome) ? "text failed" : "text note", title: OUTCOME_HELP[run.outcome] }, `${STATE_WORDS[run.outcome]}${run.reason ? `: ${run.reason}` : `. ${OUTCOME_HELP[run.outcome]}`}`),
    difference && tick !== difference.tick && h("button", { "data-key": "difference", title: "Go to the first difference (X)", onclick: () => actions.seek(difference.tick) }, `Go to tick ${difference.tick}`),
    h("div", { class: "switch", role: "group", "aria-label": "Which moment to show" },
      h("button", { "data-key": "before", "aria-pressed": String(before !== undefined), title: "The scene one tick earlier (C)", onclick: () => actions.showBefore(true) }, "Before"),
      h("button", { "data-key": "after", "aria-pressed": String(before === undefined), title: "The scene after this step (C)", onclick: () => actions.showBefore(false) }, "After")),
    expected && h("div", { class: "switch", role: "group", "aria-label": "Which result to show" }, button("actual", "Actual"), button("expected", "Expected")),
  ].filter((node) => node instanceof Node)
}

/** Asks before anything of Mojang's is downloaded. `how` says from where to where, and how much. */
export function texturesCard(store: Store, actions: TextureActions, how: (version: string) => string): HTMLElement {
  const card = h("div", { class: "textures" })
  store.listen((state, changed) => {
    if (changed("assets", "consentClosed", "opened", "textures")) render(card, textures(state, actions, how))
  })
  return card
}

function textures({ assets, consentClosed, opened, textures: on }: AppState, actions: TextureActions, how: (version: string) => string): Node | false {
  if (!assets || !opened) return false
  const version = opened.run.engine.minecraft
  const card = (...content: Parameters<typeof h>[2][]) => h("section", { class: "card", "aria-label": "Block textures" }, ...content)
  switch (assets.state) {
    case "ready":
      return h("button", { "data-key": "textures", "aria-pressed": String(on), title: "Real textures or coloured shapes (B)", onclick: () => actions.setTextures(!on) }, "Textures")
    case "downloading": {
      const part = assets.total > 0 ? assets.received / assets.total : undefined
      return card(h("p", { "aria-live": "polite" }, `Downloading the textures of Minecraft ${version}`),
        h("progress", { "aria-label": "Download", ...(part !== undefined && { value: part }) }))
    }
    case "missing":
    case "failed": {
      if (consentClosed) return h("button", { "data-key": "textures", onclick: () => actions.closeConsent(false) }, "Minecraft textures")
      return card(
        h("h3", {}, assets.state === "failed" ? "The textures could not be downloaded" : "Use Minecraft's textures?"),
        assets.state === "failed" && h("p", { class: "problem" }, assets.message),
        h("p", {}, how(version)),
        h("p", { class: "note" }, "They belong to Mojang and fall under the Minecraft EULA."),
        h("div", { class: "row" },
          h("button", { "data-key": "download", onclick: () => actions.downloadTextures() }, assets.state === "failed" ? "Try again" : "Download from Mojang"),
          h("button", { "data-key": "textures", onclick: () => actions.closeConsent(true) }, "Keep simple shapes")))
    }
  }
}

const KEYS: [string, string][] = [
  ["Space", "Play or pause"],
  ["Left, Right", "One tick back or forward"],
  ["Shift + Left, Right", "Previous or next change"],
  ["Home, End", "First or last tick"],
  ["X", "Go to the first difference"],
  ["E", "Switch between actual and expected"],
  ["Up, Down", "Previous or next step"],
  ["C", "Before or after the step"],
  ["J, K", "Next or previous test"],
  ["1 to 7", "Changes, expected, signals, source, log, engines, network"],
  ["R", "Run this test again"],
  ["W, A, S, D", "Turn the scene"],
  ["+, -", "Zoom"],
  ["F", "Show the whole scene"],
  ["V", "Full screen, with a camera that flies"],
  ["B", "Textures or coloured shapes"],
  ["T", "Light or dark theme"],
  ["/", "Search tests"],
  ["Esc", "Unselect the block, then close the test"],
]

export function helpDialog(): HTMLDialogElement {
  const dialog: HTMLDialogElement = h("dialog", { "aria-labelledby": "keys" },
    h("h2", { id: "keys" }, "Keyboard shortcuts"),
    h("dl", {}, KEYS.flatMap(([keys, meaning]) => [h("dt", {}, keys), h("dd", {}, meaning)])),
    h("button", { onclick: () => dialog.close() }, "Close"))
  return dialog
}
