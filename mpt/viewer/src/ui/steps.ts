import { sameTest } from "../../shared/job.ts"
import type { SceneActions } from "../actions.ts"
import { currentStep, type Opened } from "../model/opened.ts"
import { RECORDING } from "../model/servers.ts"
import { partingTick, type Step, type StepKind, type StepLine } from "../model/steps.ts"
import { type AppState, type Store, stepsShown } from "../state.ts"
import { h, render, svg } from "./dom.ts"
import { breakable, count, stateMark } from "./words.ts"

const KINDS: Record<StepKind, string> = {
  scene: "M8 2l5.5 3v6L8 14l-5.5-3V5zM2.5 5 8 8l5.5-3M8 8v6",
  use: "M4 2.5 12.5 8l-4 1-2 3.5z",
  break: "M3 3h10v10H3zM6 6l4 4M10 6l-4 4",
  move: "M2.5 8h11M9.5 4l4 4-4 4",
  hold: "M3 5.5h10V13H3zM5.5 5.5V3h5v2.5",
  command: "M3 4.5 6.5 8 3 11.5M8.5 12H13",
  spawn: "M8 3v10M3 8h10",
  give: "M2.5 6h11v7.5h-11zM8 6v7.5M8 6C4 6 5 2 8 6c3-4 4 0 0 0",
  restart: "M12.5 8A4.5 4.5 0 1 1 11 4.6M11.5 2v3h-3",
  pack: "M2.5 12.5v-9h4l1.5 2h5.5v7z",
  other: "M8 5.5a2.5 2.5 0 1 0 .01 0z",
  join: "M8 3a2.2 2.2 0 1 0 .01 0zM3.5 13.5c0-5 9-5 9 0",
  leave: "M8 3a2.2 2.2 0 1 0 .01 0zM3.5 13.5c0-5 9-5 9 0",
  time: "M8 2.5a5.5 5.5 0 1 0 .01 0zM8 5v3.2l2 1.3",
  check: "M7 2.5a4.5 4.5 0 1 0 .01 0zM10.5 10.5l3 3",
  change: "M8 5.5a2.5 2.5 0 1 0 .01 0z",
  end: "M4 14V2.5h8l-2 3 2 3H4",
}

const STATE_OF = { done: undefined, pass: "pass", fail: "fail", flaky: "flaky", "not-reached": "not-run" } as const
export const STEP_WORDS: Record<Step["state"], string> = { done: "done", pass: "passed", fail: "failed", flaky: "not the same every time", "not-reached": "not reached" }

export const kindIcon = (kind: StepKind): SVGSVGElement => svg("svg", { class: "kind", viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: KINDS[kind] }))

const MOST_STEPS = 300
const MOST_LINES = 12

/** The course of the test, one line for each thing that it did or checked. */
export function stepList(store: Store, actions: SceneActions): HTMLElement {
  const head = h("header", { class: "steps-head" })
  const list = h("ol", { class: "steps-list", role: "listbox", "aria-label": "Steps of the test" })
  const revealCurrent = () => reveal(list, list.querySelector<HTMLElement>(`[aria-selected="true"]`))
  let shown: { from: number; current: Step | undefined } | undefined
  store.listen((state, changed) => {
    const { opened } = state
    if (!opened || !changed("opened", "tick", "step", "beside", "name", "job", "live")) return
    const steps = stepsShown(state)
    const current = currentStep(steps, state.tick, state.step)
    const from = windowOf(steps, current)
    if (changed("opened", "job", "live", "beside", "name")) render(head, heading(state, steps, state.live ? "live" : isRunning(state) ? "again" : undefined))
    if (shown?.from !== from || changed("opened", "beside", "name")) render(list, rows(state, opened, steps, current, from))
    else if (shown.current !== current) {
      // While the ticks go by, only two rows look different.
      for (const step of [shown.current, current]) if (step) list.querySelector(`[data-step="${CSS.escape(step.id)}"]`)?.replaceWith(row(step, step === current, state.name))
    }
    const isElsewhere = shown?.from !== from || shown.current !== current
    shown = { from, current }
    if (isElsewhere) revealCurrent()
  })
  // A hidden list cannot scroll, so it does so when it comes back.
  new ResizeObserver(revealCurrent).observe(list)
  list.addEventListener("click", (event) => {
    const id = (event.target as Element).closest<HTMLElement>("[data-step]")?.dataset.step
    const step = stepsShown(store.state).find((each) => each.id === id)
    if (step) actions.openStep(step)
  })
  return h("section", { class: "steps" }, head, list)
}

function isRunning({ job, test }: AppState): boolean {
  return job?.status === "running" && test !== undefined && job.tests.some((each) => each.state === "running" && sameTest(each, test))
}

/** Only the list moves. On a phone the whole page scrolls, and must stay where it is. */
export function reveal(list: HTMLElement, row: HTMLElement | null) {
  if (!row) return
  const [view, place] = [list.getBoundingClientRect(), row.getBoundingClientRect()]
  if (place.top < view.top) list.scrollTop -= view.top - place.top
  else if (place.bottom > view.bottom) list.scrollTop += Math.min(place.bottom - view.bottom, place.top - view.top)
}

function heading({ name, beside }: AppState, steps: readonly Step[], running: "live" | "again" | undefined): Node[] {
  const own = steps.filter(({ server }) => server === undefined || server === name)
  const amount = (state: Step["state"]) => own.filter((step) => step.kind === "check" && step.state === state).length
  const elsewhere = steps.length - own.length
  const [passed, failed, open] = [amount("pass"), amount("fail"), amount("not-reached")]
  return [
    h("h3", {}, beside && name !== undefined ? `Steps on ${name}` : "Steps"),
    ...(running ? [stateMark("running"), ...(running === "again" ? [h("p", { class: "note" }, "Running again, these are from the last run")] : [])] : []),
    ...(failed > 0 ? [h("p", { class: "problem" }, `${failed} failed`)] : []),
    ...(elsewhere > 0 ? [h("p", { class: "problem" }, `${elsewhere} only on ${beside!.name}`)] : []),
    ...(passed + failed + open > 0 ? [h("p", { class: "note" }, `${count(passed, "check")} passed`)] : []),
    ...(open > 0 ? [h("p", { class: "note" }, `${open} ${running === "live" ? "to come" : "not reached"}`)] : []),
  ]
}

/** The first of the steps that are in the page. It moves in large parts, because then all rows are new. */
function windowOf(steps: readonly Step[], current: Step | undefined): number {
  const half = MOST_STEPS / 2
  const at = current ? steps.indexOf(current) : 0
  return Math.max(0, Math.min(Math.floor(at / half) * half - half / 2, steps.length - MOST_STEPS))
}

function rows({ beside, name }: AppState, opened: Opened, steps: readonly Step[], current: Step | undefined, from: number): Node[] {
  const shown = steps.slice(from, from + MOST_STEPS)
  const parting = beside && partingTick(opened.actual, beside.opened.actual)
  const partsAt = parting === undefined ? undefined : (shown.find((step) => step.kind === "check" && step.tick === parting) ?? shown.find((step) => step.tick >= parting))
  return [
    ...(from > 0 ? [h("li", { class: "note more" }, count(from, "earlier step"))] : []),
    ...shown.flatMap((step) => [
      ...(step === partsAt ? [h("li", { class: "parting" }, `${name} and ${beside!.name} differ from here on`)] : []),
      row(step, step === current, name),
    ]),
    ...(from + shown.length < steps.length ? [h("li", { class: "note more" }, count(steps.length - from - shown.length, "later step"))] : []),
  ]
}

function row({ id, kind, state, title, tick, until, player, server, lines }: Step, current: boolean, name = "here"): HTMLElement {
  const mark = STATE_OF[state]
  const most = current ? MOST_LINES : state === "fail" ? 1 : 0
  return h("li", { class: `step ${state} ${kind}`, role: "option", "data-key": `step ${id}`, "data-step": id, "aria-selected": String(current), "aria-label": `${state === "not-reached" ? "" : `Tick ${tick}: `}${title}, ${STEP_WORDS[state]}${server === undefined ? "" : ` on ${server}`}` },
    h("div", { class: "step-line" },
      mark ? stateMark(mark, STEP_WORDS[state]) : kindIcon(kind),
      h("span", { class: "title", title }, title, player !== undefined && h("small", {}, ` seen by ${player}`)),
      server !== undefined && h("span", { class: "server", title: `Only on ${server}` }, server),
      state !== "not-reached" && h("span", { class: "number" }, until !== undefined && until > tick ? `${tick}–${until}` : tick)),
    most > 0 && lines.length > 0 && h("ul", { class: "step-details" }, lines.slice(0, most).map((line) => detail(line, server ?? name)), lines.length > most && h("li", { class: "note" }, `and ${lines.length - most} more`)))
}

function detail({ text, where, expected, actual }: StepLine, name: string): HTMLElement {
  return h("li", {},
    h("p", {}, text, " ", where !== undefined && h("span", { class: "position" }, where)),
    expected !== undefined && h("dl", {}, h("dt", {}, RECORDING), h("dd", {}, h("code", {}, breakable(expected))), h("dt", {}, name), h("dd", { class: "problem" }, h("code", {}, breakable(actual!)))))
}
