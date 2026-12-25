import { sameTest } from "../shared/job.ts"
import type { TestRef } from "../shared/runner.ts"
import { type Filter, type Kind, KINDS, NO_FILTER } from "./model/list.ts"
import type { Side } from "./model/world.ts"
import { type View, VIEWS } from "./state.ts"

/** Everything a link needs to show the same thing again. */
export interface Address {
  run?: string
  test?: TestRef
  view: View
  tick?: number
  side: Side
  player?: string
  block?: string
  filter: Filter
}

export function readAddress(search: string): Address {
  const query = new URLSearchParams(search)
  const text = (name: string) => query.get(name) || undefined
  const [run, file, name, player, block, tick] = ["run", "file", "test", "player", "block", "tick"].map(text)
  const view = text("view") as View
  const kinds = (text("show") ?? "").split(",") as Kind[]
  return {
    ...(run && { run }),
    ...(!run && file && name && { test: { file, name } }),
    view: VIEWS.includes(view) ? view : "changes",
    ...(tick && /^\d+$/.test(tick) && { tick: Number(tick) }),
    side: text("side") === "expected" ? "expected" : "actual",
    ...(player && { player }),
    ...(block && /^-?\d+ -?\d+ -?\d+$/.test(block) && { block }),
    filter: { text: text("q") ?? "", kinds: new Set(KINDS.filter((kind) => kinds.includes(kind))), engine: text("engine"), compare: query.has("compare") },
  }
}

/** The tick and player of a link count only for the run that it names, or for the test when it names no run. */
export function placeFor(link: Address, runId: string | undefined, test: TestRef | undefined): Pick<Address, "tick" | "player"> {
  const isMeant = link.run ? link.run === runId : link.test && test && sameTest(link.test, test)
  return isMeant ? { ...(link.tick !== undefined && { tick: link.tick }), ...(link.player && { player: link.player }) } : {}
}

export function writeAddress(address: Omit<Address, "filter"> & { filter?: Filter }): string {
  const query = new URLSearchParams()
  const { text: words, kinds, engine, compare } = address.filter ?? NO_FILTER
  if (words) query.set("q", words)
  if (kinds.size > 0) query.set("show", [...kinds].join())
  if (engine !== undefined) query.set("engine", engine)
  if (compare) query.set("compare", "yes")
  if (address.run) query.set("run", address.run)
  else if (address.test) {
    query.set("file", address.test.file)
    query.set("test", address.test.name)
  }
  if (address.view !== "changes") query.set("view", address.view)
  if (address.run) {
    if (address.tick !== undefined) query.set("tick", String(address.tick))
    if (address.side === "expected") query.set("side", "expected")
    if (address.player) query.set("player", address.player)
    if (address.block) query.set("block", address.block)
  }
  const text = query.toString().replaceAll("%2F", "/").replaceAll("%2C", ",")
  return text ? `?${text}` : "/"
}
