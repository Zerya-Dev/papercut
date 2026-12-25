import type { TestRef } from "../../shared/runner.ts"
import type { Actions } from "../actions.ts"
import { catalog } from "../model/catalog.ts"
import { type Store, stepsShown } from "../state.ts"
import { currentStep } from "../model/opened.ts"
import { h, render } from "./dom.ts"
import { reveal } from "./steps.ts"

const TOKENS = /(\/\/.*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|from|const|let|await|async|for|of|in|if|else|return|function|export|new|true|false|undefined)\b|\b(\d[\d_]*)\b/g
const KINDS = ["comment", "string", "keyword", "number"]

export function sourceView(store: Store, actions: Pick<Actions, "openInEditor">, load: (file: string) => Promise<string>): HTMLElement {
  const view = h("div", { class: "source-view" })
  const bar = h("div", { class: "source-bar" })
  let shown = 0
  followStep(store, view)
  store.listen(async (state, changed) => {
    const { test, tests } = state
    if (state.view !== "source" || !test || !changed("view", "test", "tests")) return
    const turn = ++shown
    const node = tests && catalog(tests, state.runs).find(test)
    bar.hidden = !node?.listed
    if (!node?.listed) return render(view, h("p", { class: "note" }, tests?.runner ? `${test.file} is not among the current tests.` : "The source is shown when the viewer runs with the tests, through mpt view."))
    try {
      const source = await load(test.file)
      if (turn !== shown) return
      show(view, source, node)
      markStep(store, view)
    } catch (error) {
      if (turn === shown) render(view, h("p", { class: "problem" }, `${test.file} cannot be read: ${(error as Error).message}`))
    }
  })
  store.listen((state, changed) => {
    const { tick, step, test, tests, runs, about } = state
    if (!test || !changed("opened", "tick", "step", "test", "tests", "about")) return
    const line = currentStep(stepsShown(state), tick, step)?.source?.line ?? catalog(tests, runs).find(test)?.line ?? 1
    render(bar, sourceBar(`${test.file}:${line}`, line, about.editor, actions))
  })
  return h("div", { class: "source" }, bar, h("div", { class: "source-scroll" }, view))
}

/** The page only shows the code. It is changed in an editor. */
function sourceBar(place: string, line: number, editor: string | undefined, actions: Pick<Actions, "openInEditor">): Node[] {
  const copy: HTMLButtonElement = h("button", { "data-key": "copy", "data-place": place, onclick: async () => {
    copy.textContent = await navigator.clipboard.writeText(place).then(() => "Copied", () => "The browser refused")
    setTimeout(() => (copy.textContent = "Copy path"), 1500)
  } }, "Copy path")
  return [
    h("p", { class: "position one-line" }, place),
    h("p", { class: "note" }, "Read only"),
    ...(editor === undefined ? [] : [h("button", { "data-key": "edit", "data-place": place, onclick: () => actions.openInEditor(line) }, `Open in ${editor}`)]),
    copy,
  ]
}

/** Keeps the line of the open step marked. */
export function followStep(store: Store, view: HTMLElement) {
  store.listen((_, changed) => {
    if (changed("opened", "tick", "step", "view")) markStep(store, view)
  })
}

export function markStep({ state }: Store, view: HTMLElement) {
  const line = currentStep(stepsShown(state), state.tick, state.step)?.source?.line
  view.querySelector(".line.now")?.classList.remove("now")
  const row = line !== undefined && view.querySelectorAll(".line")[line - 1]
  if (row) row.classList.add("now")
  if (view.parentElement) reveal(view.parentElement, row instanceof HTMLElement ? row : view.querySelector<HTMLElement>(".mine"))
}

function show(view: HTMLElement, source: string, { line = 1 }: TestRef & { line?: number }) {
  const lines = source.replace(/\n$/, "").split("\n")
  const end = lines.findIndex((text, index) => index >= line && /^\}\)/.test(text))
  const rows = lines.map((text, index) => {
    const mine = index + 1 >= line && index <= (end < 0 ? line - 1 : end)
    return h("div", { class: mine ? "line mine" : "line" }, h("span", { class: "number", "aria-hidden": "true" }, index + 1), h("code", {}, coloured(text)))
  })
  render(view, h("pre", {}, rows))
}

export function coloured(text: string): (Node | string)[] {
  const parts: (Node | string)[] = []
  let at = 0
  for (const match of text.matchAll(TOKENS)) {
    const kind = KINDS[match.slice(1).findIndex((group) => group !== undefined)]!
    parts.push(text.slice(at, match.index), h("span", { class: kind }, match[0]))
    at = match.index + match[0].length
  }
  return [...parts, text.slice(at)]
}
