import { type Job, sameTest } from "../../shared/job.ts"
import { type Direction, type Network, type NetworkRequest, plainName, RECORDED } from "../../shared/network.ts"
import type { Actions } from "../actions.ts"
import { durationOf, progressOf } from "../model/job.ts"
import { describeDifference, filterRows, type Mark, NO_FILTER, type PacketFilter, type PacketRow, rowOfTick, rowsOf } from "../model/network.ts"
import type { AppState, Store } from "../state.ts"
import { h, render } from "./dom.ts"
import { bytesOf, fieldsOf } from "./packet.ts"
import { rowList } from "./rows.ts"
import { ago, count, icon } from "./words.ts"

export interface PacketClient {
  network(request: NetworkRequest): Promise<Network>
  packet(capture: string, n: number): Promise<unknown>
  packetBytes(capture: string, n: number): Promise<string>
  record(request: NetworkRequest): Promise<void>
}

type Ready = Extract<Network, { state: "ready" }>
type Loaded = Network | { state: "loading" } | { state: "failed"; message: string }

const DIRECTIONS: Record<Direction, { arrow: string; words: string }> = {
  "s>c": { arrow: "↓", words: "To client" },
  "c>s": { arrow: "↑", words: "To server" },
}
const NEWER_BY_MS = 1000
/** Somebody who holds an arrow key does not want every packet on the way. */
const SETTLE_MS = 60

/** The packets of the open test, from a recording of the proxy, next to what the reference sent. */
export function networkView(store: Store, actions: Actions, client: PacketClient): HTMLElement {
  let loaded: Loaded = { state: "loading" }
  let request: NetworkRequest | undefined
  let asked = 0
  let seenJob = 0
  let seenPhases = 0
  let clock: ReturnType<typeof setInterval> | undefined
  let filter: PacketFilter = NO_FILTER
  let rows: PacketRow[] = []
  let shown: PacketRow[] = []
  let selected: PacketRow | undefined
  let opening: ReturnType<typeof setTimeout> | undefined

  const text = h("input", { type: "search", placeholder: "Filter packets", "aria-label": "Filter packets by text", oninput: () => refine({ text: text.value }) })
  const name = h("select", { "aria-label": "Name of the packets", onchange: () => refine({ name: name.value || undefined }) })
  const direction = h("div", { class: "switch", role: "group", "aria-label": "Direction" })
  const quiet = h("button", { onclick: () => refine({ everything: !filter.everything }) })
  const different = h("button", { onclick: () => refine({ different: !filter.different }) })
  const facts = h("div", { class: "network-facts" })
  const list = rowList<PacketRow>("Packets", packetRow, select)
  const detail = h("section", { class: "packet", "aria-label": "Packet" })
  const bar = h("div", { class: "network-bar" }, text, name, direction, different, quiet)
  const body = h("div", { class: "network-body" }, list.element, detail)
  const message = h("div", { class: "network-message" })
  const view = h("div", { class: "network" }, bar, body, facts, message)

  function packetRow(row: PacketRow, before: PacketRow | undefined): HTMLElement {
    const { arrow, words } = DIRECTIONS[row.dir]
    return h("div", { class: `packet-row${row.tick === store.state.tick ? " now" : ""}${row.quiet ? " quiet-row" : ""}${row.broken ? " broken" : ""}`, title: row.text },
      h("span", { class: "tick" }, before && before.tick === row.tick ? "" : row.tick ?? "end"),
      h("span", { class: "dir", title: words, "aria-label": words }, arrow),
      h("span", { class: "name" }, row.name),
      h("span", { class: "text" }, row.text),
      h("span", { class: `sign ${row.mark ?? ""}` }, row.mark && signOf(row, row.mark)),
      h("span", { class: "size" }, row.size === undefined ? "" : bytes(row.size)))
  }

  function refine(patch: Partial<PacketFilter>) {
    filter = { ...filter, ...patch }
    draw()
    if (selected) list.reveal(shown.indexOf(selected))
    else list.reveal(rowOfTick(shown, store.state.tick))
  }

  function select(row: PacketRow) {
    selected = row
    list.show(shown, row.key)
    if (row.tick !== undefined && row.tick !== store.state.tick) actions.seek(row.tick)
    clearTimeout(opening)
    opening = setTimeout(() => void open(row), SETTLE_MS)
  }

  function closeDetail() {
    clearTimeout(opening)
    selected = undefined
    detail.hidden = true
    list.show(shown, undefined)
    list.element.focus()
  }

  async function open(row: PacketRow, side: "own" | "reference" = row.own === undefined ? "reference" : "own") {
    if (loaded.state !== "ready") return
    const { capture, comparison } = loaded
    const compared = comparison && !("error" in comparison) ? comparison : undefined
    const place = side === "own" ? { capture, n: row.own } : compared && { capture: compared.capture, n: row.reference }
    const heading = h("header", {},
      h("h3", {}, row.name),
      h("p", { class: "note" }, [DIRECTIONS[row.dir].words.toLowerCase(), row.tick === undefined ? "after the last tick" : `tick ${row.tick}`, row.size !== undefined && side === "own" && count(row.size, "byte"), place?.n !== undefined && `no. ${place.n}`].filter(Boolean).join(", ")),
      h("button", { class: "quiet", title: "Close (Esc)", onclick: closeDetail }, "Close"))
    const both = compared && row.own !== undefined && row.reference !== undefined
    const choice = both && h("div", { class: "switch", role: "group", "aria-label": "Whose packet to show" }, (["own", "reference"] as const).map((each) =>
      h("button", { "aria-pressed": String(each === side), onclick: () => void open(row, each) }, each === "own" ? engineName() : compared.reference)))
    const differences = compared && row.differences.map((difference) => h("div", { class: "packet-difference" },
      h("p", {}, describeDifference(difference, engineName(), compared.reference)),
      difference.details.length > 0 && h("ul", {}, difference.details.map((each) => h("li", {}, h("code", {}, each)))),
      difference.more > 0 && h("p", { class: "note" }, `and ${difference.more} more`)))
    const content = h("div", {}, h("p", { class: "note" }, "Reading the packet"))
    detail.replaceChildren(heading, h("div", { class: "packet-body" }, ...[differences || [], choice || [], content].flat()))
    detail.hidden = false
    list.reveal(shown.indexOf(row))
    if (!place || place.n === undefined) return render(content, h("p", { class: row.broken ? "problem" : "note" }, row.text))
    const { n } = place
    try {
      const packet = await client.packet(place.capture, n) as { data?: unknown; error?: string }
      content.replaceChildren(...(packet.error ? [h("p", { class: "problem" }, `This packet could not be decoded: ${packet.error}`)] : [fieldsOf(packet.data)]), bytesOf(() => client.packetBytes(place.capture, n)))
    } catch (error) {
      render(content, h("p", { class: "problem" }, `The packet cannot be read: ${(error as Error).message}`))
    }
  }

  const engineName = () => request?.engine.replace(RECORDED, "") ?? ""

  function draw() {
    const { shown: next, hidden } = filterRows(rows, filter)
    shown = next
    if (selected && !shown.includes(selected)) {
      selected = undefined
      detail.hidden = true
    }
    const noise = [...hidden.values()].reduce((sum, amount) => sum + amount, 0)
    const kinds = [...hidden].sort((a, b) => b[1] - a[1]).map(([kind, amount]) => `${amount.toLocaleString("en")} ${kind}`).join(", ")
    const marked = rows.filter(({ mark }) => mark).length
    quiet.textContent = filter.everything ? "Hide noise" : noise === 0 ? "Nothing hidden" : `Show ${noise.toLocaleString("en")} hidden`
    quiet.title = filter.everything ? "Hide keep-alive, time, chunks, movement and test ticks" : kinds
    quiet.disabled = !filter.everything && noise === 0
    quiet.setAttribute("aria-pressed", String(filter.everything))
    different.textContent = `${count(marked, "difference")}`
    different.title = "Show only packets that are not as in the reference"
    different.disabled = marked === 0
    different.hidden = loaded.state !== "ready" || !loaded.comparison
    different.setAttribute("aria-pressed", String(filter.different))
    render(direction, ([undefined, "s>c", "c>s"] as const).map((dir) =>
      h("button", { "data-key": `dir ${dir}`, "aria-pressed": String(filter.dir === dir), onclick: () => refine({ dir }) }, dir ? `${DIRECTIONS[dir].arrow} ${DIRECTIONS[dir].words}` : "All")))
    list.show(shown, selected?.key)
    drawFacts(noise === 0 ? "" : `hidden: ${kinds}`)
  }

  function drawFacts(hidden: string) {
    if (loaded.state !== "ready") return
    const { comparison, recorded, record } = loaded
    const { runs, runId, job } = store.state
    const recording = recordingOf(store.state)
    const run = runs?.find(({ id }) => id === runId)
    render(facts,
      h("p", {}, `${count(shown.length, "packet")} of ${rows.length.toLocaleString("en")}${hidden && `, ${hidden}`}`),
      h("p", { class: comparison && "error" in comparison ? "problem" : "" }, comparisonText(comparison, recording ? undefined : record.find((engine) => engine !== engineName()), rows)),
      h("p", { title: "These packets come from a separate run of the test through the packet proxy." }, `Recorded ${ago(recorded)}${run && run.modified > recorded + NEWER_BY_MS ? ", before the open run" : ""}`),
      recording ? progressRow(recording) : record.length > 0 && h("button", { class: "quiet", "data-key": "record-again", disabled: !canRecord() || job?.status === "running", onclick: startRecording }, `Record ${record.length > 1 ? record.join(" and ") : "again"}`))
  }

  /** The job of the page, while it records the test that is open. */
  function recordingOf({ job }: AppState): Job | undefined {
    const isThis = request && job?.status === "running" && job.request.engine.endsWith(RECORDED) && job.request.name === request.name && plainName(job.request.engine) === engineName()
    return isThis ? job : undefined
  }

  function wordsOf(job: Job): string {
    const last = job.phases.at(-1)
    return `${progressOf(job)}${last ? `, ${durationOf(last, Date.now())}` : ""}`
  }

  function progressRow(job: Job): HTMLElement {
    return h("div", { class: "row" },
      h("p", { class: "note recording-now" }, wordsOf(job)),
      h("button", { "data-key": "stop", onclick: () => actions.stop() }, icon("stop"), "Stop"))
  }

  const canRecord = () => {
    const { tests } = store.state
    return request !== undefined && tests?.runner === true && tests.tests.some((test) => sameTest(test, request!))
  }

  function startRecording() {
    if (!request) return
    client.record(request).catch((error: Error) => {
      loaded = { state: "failed", message: error.message }
      drawAll()
    })
  }

  function drawAll() {
    const ready = loaded.state === "ready"
    for (const part of [bar, body, facts]) part.hidden = !ready
    message.hidden = ready
    if (loaded.state === "ready") {
      const names = [...Map.groupBy(rows, (row) => row.name)].map(([each, all]) => [each, all.length] as const).sort((a, b) => a[0].localeCompare(b[0]))
      if (filter.name !== undefined && !names.some(([each]) => each === filter.name)) filter = { ...filter, name: undefined }
      name.replaceChildren(h("option", { value: "" }, "All names"), ...names.map(([each, amount]) => h("option", { value: each, selected: each === filter.name }, `${each} (${amount.toLocaleString("en")})`)))
      return draw()
    }
    render(message, messageOf(loaded, store.state))
  }

  function messageOf(state: Exclude<Loaded, Ready>, { job, opened }: AppState): Node[] {
    if (!opened) return [h("p", { class: "note" }, "Open a run to see its packets.")]
    if (state.state === "loading") return [h("p", { class: "note" }, "Reading the packets")]
    const recording = recordingOf(store.state)
    const engine = engineName()
    const again = state.state === "none" ? state.record : []
    return [
      h("p", { class: state.state === "failed" ? "problem" : "" }, state.state === "failed" ? `The packets cannot be shown: ${state.message}` : `No recording has the packets of this test on ${engine}.`),
      recording
        ? progressRow(recording)
        : again.length > 0 && canRecord() && [
          h("p", { class: "note" }, `This runs the test once more, on ${again.join(" and ")} behind the packet proxy. The open run stays as it is.`),
          h("button", { "data-key": "record", disabled: job?.status === "running", title: job?.status === "running" ? "Another run is still going" : undefined, onclick: startRecording }, "Record the packets"),
        ],
      state.state === "none" && again.length === 0 && h("p", { class: "note" }, `This viewer cannot record ${engine}. Only engines behind the proxy can be recorded, through mpt view.`),
      job?.status === "broken" && job.request.engine.endsWith(RECORDED) && h("pre", { class: "problem" }, job.message),
    ].flat().filter((node) => node instanceof Node)
  }

  /** `quietly` leaves what is shown until there is something new. */
  async function load(quietly = false) {
    const turn = ++asked
    const wanted = request!
    let kept: number | undefined
    try {
      const next = await client.network(wanted)
      if (turn !== asked) return
      const before = loaded
      loaded = next
      if (before.state === "ready" && next.state === "ready" && isSameRecording(before, next)) return drawAll()
      if (before.state === "ready" && next.state === "ready" && before.recorded === next.recorded) kept = selected?.own
      rows = next.state === "ready" ? rowsOf(next.packets, next.comparison && !("error" in next.comparison) ? next.comparison.differences : []) : []
    } catch (error) {
      if (turn !== asked || (quietly && loaded.state !== "loading")) return
      loaded = { state: "failed", message: (error as Error).message }
      rows = []
    }
    selected = kept === undefined ? undefined : rows.find(({ own }) => own === kept)
    drawAll()
    if (selected) return
    detail.hidden = true
    list.reveal(rowOfTick(shown, store.state.tick))
  }

  store.listen((state, changed) => {
    if (state.view !== "network") return clearInterval(clock)
    const { opened, job, tick } = state
    const next: NetworkRequest | undefined = opened && {
      file: opened.run.test.file, name: opened.run.test.name, engine: opened.run.engineName ?? opened.run.engine.engine, ...(opened.player && { player: opened.player }),
    }
    const finished = job && job.status !== "running" && job.id !== seenJob && job.request.engine.endsWith(RECORDED)
    if (finished) seenJob = job.id
    const isSame = JSON.stringify(next) === JSON.stringify(request)
    if (isSame && next && finished && loaded.state === "ready") return void load()
    if (!isSame || (next && finished)) {
      if (!next || !request || !sameTest(next, request)) filter = { ...NO_FILTER, everything: filter.everything }
      text.value = filter.text
      request = next
      loaded = { state: "loading" }
      drawAll()
      if (next) void load()
      return
    }
    // Somebody may have recorded this test from a terminal.
    if (next && loaded.state === "none" && changed("runs")) void load()
    const recording = recordingOf(state)
    clearInterval(clock)
    if (recording) clock = setInterval(() => view.querySelectorAll(".recording-now").forEach((words) => (words.textContent = wordsOf(recording))), 1000)
    const phases = recording?.phases.length ?? 0
    if (phases > seenPhases) void load(true)
    seenPhases = phases
    if (changed("job", "runs", "tests", "runId", "view")) drawAll()
    if (changed("tick", "view")) {
      list.show(shown, selected?.key)
      if (selected?.tick !== tick) list.reveal(rowOfTick(shown, tick))
    }
  })
  view.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || detail.hidden || event.target === text) return
    event.stopPropagation()
    closeDetail()
  })
  detail.hidden = true
  return view
}

function signOf({ differences }: PacketRow, mark: Mark): string {
  const moved = differences.find((difference) => difference.moved !== undefined)?.moved
  return mark === "moved" && moved !== undefined ? `${moved > 0 ? "+" : "−"}${count(Math.abs(moved), "tick")}` : mark
}

const isSameRecording = (one: Ready, other: Ready): boolean => one.capture === other.capture && one.recorded === other.recorded
  && JSON.stringify(one.comparison) === JSON.stringify(other.comparison)

function comparisonText(comparison: Ready["comparison"], lacking: string | undefined, rows: readonly PacketRow[]): string {
  if (!comparison) return lacking ? `No recording of ${lacking} to compare with` : ""
  if ("error" in comparison) return `Not compared: ${comparison.error}`
  const amounts = Map.groupBy(rows.filter(({ mark }) => mark), ({ mark }) => mark!)
  const parts = [...amounts].map(([mark, all]) => `${all.length.toLocaleString("en")} ${mark}`)
  return parts.length > 0 ? `Compared with ${comparison.reference}: ${parts.join(", ")}` : `The same as ${comparison.reference}`
}

const bytes = (size: number): string => (size < 1000 ? `${size} B` : size < 1_000_000 ? `${(size / 1000).toFixed(1)} kB` : `${(size / 1_000_000).toFixed(1)} MB`)
