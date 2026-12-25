import type { SceneActions, TextureActions } from "../actions.ts"
import type { Outcome } from "../../../src/protocol.ts"
import { RECORDING } from "../model/servers.ts"
import { type Opened, troubleOf } from "../model/opened.ts"
import { partingTick, plainReason } from "../model/steps.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { breakable, OUTCOME_HELP, showDifference, STATE_WORDS } from "./words.ts"

const BAD: Outcome[] = ["fail", "error", "setup-failed"]

/** What there is to know about the open run besides its scene. A pass says nothing. `ofBoth` leaves the results of two servers to their scenes. */
export function verdictBar(store: Store, actions: SceneActions, { ofBoth = false } = {}): HTMLElement {
  const bar = h("div", { class: "verdict" })
  store.listen((state, changed) => {
    if (changed("opened", "tick", "live", "beside", "name")) render(bar, state.opened && verdict(state, actions, ofBoth && state.beside !== undefined))
  })
  return bar
}

function verdict({ opened, tick, live, beside, name = "it" }: AppState, actions: SceneActions, isTold: boolean): Node[] {
  const { run, difference, actual } = opened!
  const goTo = (to: number, title: string) => goButton(to, tick, title, actions)
  if (difference && !isTold) {
    const sides = showDifference(difference)
    return [
      h("p", { class: "text failed", title: `Tick ${difference.tick}, ${difference.where}\nrecorded: ${sides.expected}\n${name}: ${sides.actual}` },
        `First difference at tick ${difference.tick}, ${difference.where}: ${RECORDING} `, h("code", {}, sides.expected), `, ${name} `, h("code", {}, sides.actual), difference.reads && `, which reads: ${difference.reads}`),
      goTo(difference.tick, "Go to the first difference (X)"),
    ].filter((node) => node instanceof Node)
  }
  if (live) return [h("p", { class: "text live" }, `Running, ${run.lastTick === 0 ? "placing the scene" : `tick ${run.lastTick} is done`}`)]
  const parting = beside && partingTick(actual, beside.opened.actual)
  return [
    !isTold && run.outcome !== "pass" && run.outcome !== "recorded" && h("p", { class: BAD.includes(run.outcome) ? "text failed" : "text note", title: OUTCOME_HELP[run.outcome] }, `${STATE_WORDS[run.outcome]}: ${run.reason ?? OUTCOME_HELP[run.outcome]}`),
    parting !== undefined && h("p", { class: "text note" }, `${name} and ${beside!.name} are not the same from tick ${parting} on.`),
    parting !== undefined && goTo(parting, "Go to where they part"),
  ].filter((node) => node instanceof Node)
}

const goButton = (to: number, tick: number, title: string, actions: SceneActions) =>
  to !== tick && h("button", { "data-key": "difference", title, onclick: () => actions.seek(to) }, `Go to tick ${to}`)

const isGood = (outcome: Outcome) => outcome === "pass" || outcome === "recorded" || outcome === "explored"

/** The result of one of two servers, above its scene. The page has ticks up to `last`. */
export function resultLine(opened: Opened, tick: number, last: number, actions: SceneActions): Node[] {
  const { outcome, reason } = opened.run
  if (outcome === "recorded" || outcome === "explored") return []
  const trouble = isGood(outcome) ? undefined : troubleOf(opened)
  const go = trouble && goButton(Math.min(trouble.tick, last), tick, "Go to where it went wrong", actions)
  if (!opened.difference) {
    const why = reason === undefined ? "" : `: ${plainReason(reason)}`
    return [h("p", { class: BAD.includes(outcome) ? "failed" : "note" }, `${STATE_WORDS[outcome]}${why}`), ...(go ? [go] : [])]
  }
  const { where, expected, actual } = opened.difference
  const sides = showDifference({ expected, actual })
  return [
    h("p", { class: "failed", title: `expected: ${sides.expected}\ngot: ${sides.actual}` }, `Failed at tick ${opened.difference.tick}, ${where}: got `, h("code", {}, breakable(sides.actual)), ", expected ", h("code", {}, breakable(sides.expected))),
    ...(go ? [go] : []),
  ]
}

type TextureState = Pick<AppState, "assets" | "consentClosed" | "textures"> & { opened: { minecraft: string } | undefined }

/** Asks before anything of Mojang's is downloaded. `how` says from where to where, and how much. */
export function texturesCard<State extends TextureState>(store: Store<State>, actions: TextureActions, how: (version: string) => string): HTMLElement {
  const card = h("div", { class: "textures" })
  store.listen((state, changed) => {
    if (changed("assets", "consentClosed", "opened", "textures")) render(card, state.assets && state.opened && drawingSelect(state, actions), textures(state, actions, how))
  })
  return card
}

export function chooseDrawing(isReady: boolean, textured: boolean, actions: TextureActions) {
  actions.setTextures(textured)
  if (!isReady) actions.closeConsent(!textured)
}

/** How the scene is drawn. Without the textures, choosing them asks first. */
function drawingSelect({ assets, textures }: TextureState, actions: TextureActions): HTMLElement {
  const isTextured = assets?.state === "ready" && textures
  const select = h("select", { "data-key": "drawing", "aria-label": "How the scene is drawn", title: "How the scene is drawn (B)", onchange: () => {
    const wanted = select.value === "textures"
    if (assets?.state !== "ready") select.value = "shapes"
    chooseDrawing(assets?.state === "ready", wanted, actions)
  } }, h("option", { value: "textures", selected: isTextured }, "Minecraft textures"), h("option", { value: "shapes", selected: !isTextured }, "Simple shapes"))
  return select
}

function textures({ assets, consentClosed, opened }: TextureState, actions: TextureActions, how: (version: string) => string): Node | false {
  if (!assets || !opened) return false
  const { minecraft: version } = opened
  const card = (...content: Parameters<typeof h>[2][]) => h("section", { class: "card", "aria-label": "Block textures" }, ...content)
  switch (assets.state) {
    case "ready":
      return false
    case "downloading": {
      const part = assets.total > 0 ? assets.received / assets.total : undefined
      return card(h("p", { "aria-live": "polite" }, `Downloading the textures of Minecraft ${version}`),
        h("progress", { "aria-label": "Download", ...(part !== undefined && { value: part }) }))
    }
    case "missing":
    case "failed": {
      if (consentClosed) return false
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
  ["[, ]", "Move the timeline"],
  ["{, }, 0", "Zoom the timeline, or show the whole run"],
  ["X", "Go to the first difference"],
  ["Up, Down", "Previous or next step"],
  ["C", "Compare with another server, or stop"],
  ["J, K", "Next or previous test"],
  ["1 to 6", "Changes, signals, source, log, servers, network"],
  ["R", "Run this test again"],
  ["W, A, S, D", "Turn the scene"],
  ["+, -", "Zoom"],
  ["F", "Show the whole scene"],
  ["V", "Full screen, with a camera that flies"],
  ["B", "Minecraft textures or simple shapes"],
  ["T", "Light or dark theme"],
  ["/", "Search tests"],
  ["Esc", "Unselect the block, then close the test"],
]

export function helpDialog(store: Store): HTMLDialogElement {
  const code = h("p", { class: "note" })
  store.listen(({ about: { commit, runs } }, changed) => {
    if (!changed("about")) return
    code.hidden = !commit
    code.textContent = commit ? `The code is at commit ${commit.hash}${commit.isDirty ? ", with changes that are not committed" : ""}.${runs ? ` The runs are beside commit ${runs.hash}.` : ""} Results from before it are paler.` : ""
  })
  const dialog: HTMLDialogElement = h("dialog", { "aria-labelledby": "keys" },
    h("h2", { id: "keys" }, "Keyboard shortcuts"),
    h("dl", {}, KEYS.flatMap(([keys, meaning]) => [h("dt", {}, keys), h("dd", {}, meaning)])),
    code,
    h("button", { onclick: () => dialog.close() }, "Close"))
  return dialog
}
