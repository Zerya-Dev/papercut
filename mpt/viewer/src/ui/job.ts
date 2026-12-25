import { hasEnded, type Job, type Phase, sameTest } from "../../shared/job.ts"
import type { Actions } from "../actions.ts"
import type { State } from "../model/catalog.ts"
import { durationOf, endsOf, lastLines, progressOf, type ServerEnd, serverOf } from "../model/job.ts"
import type { Filter } from "../model/list.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { STATE_WORDS, stateMark } from "./words.ts"

const TAIL = 4

/** Calls back now and with each second for as long as the job runs. */
function everySecond(store: Store, draw: (state: AppState) => void) {
  let clock: ReturnType<typeof setInterval> | undefined
  store.listen((state, changed) => {
    if (!changed("job", "awaited", "test")) return
    clearInterval(clock)
    clock = state.job?.status === "running" ? setInterval(() => draw(store.state), 1000) : undefined
    draw(state)
  })
}

/** What the page runs right now, or how the last run ended, in one line. */
export function jobStatus(store: Store, actions: Actions): HTMLElement {
  const bar = h("progress", { "aria-label": "Finished tests" })
  const text = h("p", { class: "note" })
  const output = h("button", { class: "quiet", "data-key": "output", onclick: () => actions.showOutput() }, "Output")
  const ends = h("ul", { class: "ends", "aria-label": "Results of the last run" })
  const element = h("div", { class: "job-status" }, bar, text, ends, output)
  const drawStatus = ({ job, filter }: AppState) => {
    element.hidden = !job
    if (!job) return
    const isRunning = job.status === "running"
    bar.hidden = !isRunning
    bar.max = Math.max(job.tests.length, 1)
    bar.value = job.tests.filter(hasEnded).length
    const last = job.phases.at(-1)
    text.hidden = !isRunning
    ends.hidden = isRunning
    text.textContent = isRunning ? `${progressOf(job)}${last ? `, ${durationOf(last, Date.now())}` : ""}` : ""
    const all = [...job.earlier, job]
    render(ends, isRunning ? [] : endsOf(job).map((end, index) => endRow(end, all[index]!.status === "broken", filter.result, actions)))
    output.hidden = lastLines(job, 1).length === 0
  }
  everySecond(store, drawStatus)
  store.listen((state, changed) => changed("filter") && drawStatus(state))
  return element
}

function endRow({ server, counts, words }: ServerEnd, isBroken: boolean, chosen: Filter["result"], actions: Actions): HTMLElement {
  return h("li", { class: isBroken ? "problem" : "" }, h("span", { class: "server" }, server), counts.map(([state, amount]) => {
    const isOn = chosen?.server === server && chosen.state === state
    return h("button", { class: "quiet", "data-key": `result ${server} ${state}`, "aria-pressed": String(isOn), title: isOn ? "Show all tests again" : `Show these tests: ${STATE_WORDS[state].toLowerCase()} on ${server}`, onclick: () => actions.setFilter({ result: isOn ? undefined : { server, state } }) },
      stateMark(state), String(amount), " ", STATE_WORDS[state].toLowerCase())
  }), words !== undefined && h("span", {}, words))
}

/** Whether the open test is part of what runs, or was asked for. */
export function isAbout({ job, awaited, test }: AppState): boolean {
  if (!job || !test) return false
  if (awaited) return job.request.engine === awaited.engine && job.request.name === test.name && job.began >= awaited.since
  return job.status === "running" && job.tests.some((each) => !hasEnded(each) && sameTest(each, test))
}

/** In the place of the scene until there is one: what happens, for how long, and what a program says meanwhile. */
export function jobView(store: Store, actions: Actions): HTMLElement {
  const title = h("h2", {})
  const phases = h("ol", { class: "phases" })
  const problem = h("p", { class: "problem", role: "alert" })
  const tail = h("pre", { class: "tail" })
  const again = h("button", { "data-key": "again", onclick: () => store.state.awaited && store.state.test && actions.run(store.state.test, [store.state.awaited.engine]) }, "Try again")
  const output = h("button", { "data-key": "whole-output", onclick: () => actions.showOutput() }, "Show the whole output")
  const element = h("div", { class: "job" }, title, phases, problem, tail, h("div", { class: "row" }, again, output))
  everySecond(store, (state) => {
    const job = isAbout(state) ? state.job : undefined
    const isRunning = job?.status === "running" || (!job && state.awaited !== undefined)
    const server = job ? serverOf(job) : state.awaited?.engine
    title.textContent = isRunning ? `Getting ready to run on ${server}` : `This test did not run on ${server}`
    render(phases, (job?.phases ?? []).map((phase, index, all) => phaseRow(phase, index === all.length - 1 ? job!.status : "done")))
    problem.hidden = job?.status !== "broken"
    problem.textContent = job?.message ?? ""
    const lines = job ? lastLines(job, TAIL) : []
    tail.hidden = output.hidden = lines.length === 0
    tail.textContent = lines.join("\n")
    again.hidden = isRunning
  })
  return element
}

export function phaseRow(phase: Phase, status: Job["status"]): HTMLElement {
  const state: State = status === "running" ? "running" : status === "broken" ? "fail" : status === "stopped" ? "not-run" : "pass"
  const words = { running: "goes on", fail: "failed", "not-run": "stopped", pass: "done" }[state as "running" | "fail" | "not-run" | "pass"]
  return h("li", {}, stateMark(state, words), h("span", {}, phase.name), h("span", { class: "note" }, durationOf(phase, Date.now())))
}

/** Everything that the programs of the last job said. It grows while the job runs. */
export function outputDialog(store: Store): HTMLDialogElement {
  const title = h("h2", { id: "output-title" })
  const text = h("pre", { tabindex: 0, "aria-labelledby": "output-title" })
  const dialog: HTMLDialogElement = h("dialog", { class: "output", "aria-labelledby": "output-title", onclick: (event: MouseEvent) => event.target === dialog && dialog.close() },
    h("header", { class: "row" }, title, h("button", { "data-key": "close-output", onclick: () => dialog.close() }, "Close")), text)
  const draw = ({ job: tests, benchJob, isBench }: AppState) => {
    const job = isBench ? benchJob : tests
    if (!dialog.open || !job) return
    const isAtEnd = text.scrollTop + text.clientHeight >= text.scrollHeight - 30
    title.textContent = "wish" in job ? "Output of the benchmark" : `Output on ${serverOf(job)}`
    text.textContent = job.log.join("\n").trim() || "Nothing was written yet."
    if (isAtEnd) text.scrollTop = text.scrollHeight
  }
  store.listen((state, changed) => changed("job", "benchJob") && draw(state))
  new MutationObserver(() => {
    draw(store.state)
    text.scrollTop = text.scrollHeight
  }).observe(dialog, { attributeFilter: ["open"] })
  return dialog
}
