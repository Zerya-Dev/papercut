import { type Filter, SHOWS, type Show } from "../shared/results.ts"

/** Everything the page shows is in its link. */
export interface Address extends Filter {
  /** The id of the open test. */
  test: string | undefined
  /** Whose run is shown, and which one stands next to it. */
  left: string | undefined
  right: string | undefined
  tick: number | undefined
}

export function readAddress(search: string): Address {
  const query = new URLSearchParams(search)
  const text = (name: string) => query.get(name) || undefined
  const show = text("show") as Show
  const tick = text("tick")
  return {
    text: text("q") ?? "",
    show: SHOWS.includes(show) ? show : "all",
    server: text("on"),
    test: text("test"),
    left: text("server"),
    right: text("with"),
    tick: tick && /^\d+$/.test(tick) ? Number(tick) : undefined,
  }
}

export function writeAddress(address: Address): string {
  const query = new URLSearchParams()
  const add = (name: string, value: string | number | undefined) => value !== undefined && value !== "" && query.set(name, String(value))
  add("q", address.text)
  if (address.show !== "all") add("show", address.show)
  add("on", address.server)
  if (address.test) {
    add("test", address.test)
    add("server", address.left)
    add("with", address.right)
    add("tick", address.tick)
  }
  const text = query.toString().replaceAll("%2F", "/")
  return text ? `?${text}` : "./"
}

export const withoutTest = (address: Address): Address => ({ ...address, test: undefined, left: undefined, right: undefined, tick: undefined })
