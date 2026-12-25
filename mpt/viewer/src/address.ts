import { sameTest } from "../shared/job.ts"
import type { Outcome } from "../../src/protocol.ts"
import { OUTCOMES } from "../shared/run-file.ts"
import type { TestRef } from "../shared/runner.ts"
import { type Filter, type Kind, KINDS, NO_FILTER } from "./model/list.ts"
import { type View, VIEWS } from "./state.ts"

/** Everything a link needs to show the same thing again. */
export interface Address {
  /** The benchmark that is open, or an empty text for the newest. Without it the page shows tests. */
  bench?: string
  run?: string
  test?: TestRef
  view: View
  tick?: number
  /** The server of the page, when it is not the usual one, and those that it is compared with. */
  main?: string
  others?: readonly string[]
  /** What stands in the second scene, when a person chose it. */
  compared?: string
  isRecording: boolean
  player?: string
  block?: string
  filter: Filter
}

export function readAddress(search: string): Address {
  const query = new URLSearchParams(search)
  const text = (name: string) => query.get(name) || undefined
  const [run, file, name, player, block, tick, compared, main] = ["run", "file", "test", "player", "block", "tick", "with", "server"].map(text)
  const view = text("view") as View
  const kinds = (text("show") ?? "").split(",") as Kind[]
  const bench = query.get("bench")
  const [state, server] = [query.get("result") as Outcome, text("on")]
  return {
    ...(bench !== null && { bench }),
    ...(run && { run }),
    ...(!run && file && name && { test: { file, name } }),
    view: VIEWS.includes(view) ? view : "changes",
    ...(tick && /^\d+$/.test(tick) && { tick: Number(tick) }),
    ...(main && { main }),
    ...(query.has("compare") && { others: query.getAll("compare").filter(Boolean) }),
    ...(compared && { compared }),
    isRecording: query.has("recorded") || query.get("side") === "expected",
    ...(player && { player }),
    ...(block && /^-?\d+ -?\d+ -?\d+$/.test(block) && { block }),
    filter: { text: text("q") ?? "", kinds: new Set(KINDS.filter((kind) => kinds.includes(kind))), ...(server && OUTCOMES.includes(state) && { result: { server, state } }) },
  }
}

/** The tick and player of a link count only for the run that it names, or for the test when it names no run. */
export function placeFor(link: Address, runId: string | undefined, test: TestRef | undefined): Pick<Address, "tick" | "player"> {
  const isMeant = link.run ? link.run === runId : link.test && test && sameTest(link.test, test)
  return isMeant ? { ...(link.tick !== undefined && { tick: link.tick }), ...(link.player && { player: link.player }) } : {}
}

export function writeAddress(address: Omit<Address, "filter"> & { filter?: Filter }): string {
  const query = new URLSearchParams()
  if (address.bench !== undefined) return address.bench ? `?bench=${encodeURIComponent(address.bench)}` : "?bench"
  const { text: words, kinds, result } = address.filter ?? NO_FILTER
  if (words) query.set("q", words)
  if (kinds.size > 0) query.set("show", [...kinds].join())
  if (result) {
    query.set("result", result.state)
    query.set("on", result.server)
  }
  if (address.run) query.set("run", address.run)
  else if (address.test) {
    query.set("file", address.test.file)
    query.set("test", address.test.name)
  }
  if (address.main) query.set("server", address.main)
  for (const name of address.others ?? []) query.append("compare", name)
  if (address.view !== "changes") query.set("view", address.view)
  if (address.run) {
    if (address.tick !== undefined) query.set("tick", String(address.tick))
    if (address.isRecording) query.set("recorded", "yes")
    if (address.compared) query.set("with", address.compared)
    if (address.player) query.set("player", address.player)
    if (address.block) query.set("block", address.block)
  }
  const text = query.toString().replaceAll("%2F", "/").replaceAll("%2C", ",")
  return text ? `?${text}` : "/"
}
