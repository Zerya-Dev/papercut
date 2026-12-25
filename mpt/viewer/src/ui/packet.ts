import { hexLines } from "../model/network.ts"
import { h, render } from "./dom.ts"
import { count } from "./words.ts"

const MOST_FIELDS = 200
const MOST_BYTES = 16_384
/** Small groups start open, so that most packets can be read without a click. */
const SMALL = 12

/** All fields of a packet. What is closed is not built before somebody opens it. */
export function fieldsOf(data: unknown): Node {
  if (typeof data !== "object" || data === null) return h("p", { class: "note" }, "This packet has no fields.")
  const entries = Object.entries(data)
  return entries.length > 0 ? h("div", { class: "fields" }, some(entries, 0)) : h("p", { class: "note" }, "This packet has no fields.")
}

function some(entries: [string, unknown][], from: number): Node[] {
  const rest = entries.length - from - MOST_FIELDS
  const more = rest > 0 && h("button", { class: "quiet", onclick: () => more && more.replaceWith(...some(entries, from + MOST_FIELDS)) }, `Show ${count(Math.min(rest, MOST_FIELDS), "more entry", "more entries")} of ${rest.toLocaleString("en")}`)
  return [...entries.slice(from, from + MOST_FIELDS).map(([name, value]) => field(name, value)), ...(more ? [more] : [])]
}

function field(name: string, value: unknown): HTMLElement {
  const key = h("span", { class: "field-name" }, name)
  if (typeof value !== "object" || value === null) return h("div", { class: "field" }, key, h("code", { class: typeof value }, String(value)))
  const entries = Object.entries(value)
  if (entries.length === 0) return h("div", { class: "field" }, key, h("code", {}, Array.isArray(value) ? "[]" : "{}"))
  const plain = entries.every(([, inner]) => typeof inner !== "object")
  if (Array.isArray(value) && plain && entries.length <= 4) return h("div", { class: "field" }, key, h("code", {}, `[${value.join(", ")}]`))
  const details = h("details", { class: "field" }, h("summary", {}, key, h("span", { class: "note" }, count(entries.length, Array.isArray(value) ? "entry" : "field", Array.isArray(value) ? "entries" : "fields"))))
  let built = false
  const build = () => {
    if (!built) details.append(h("div", { class: "fields" }, some(entries, 0)))
    built = true
  }
  details.addEventListener("toggle", build)
  if (plain && entries.length <= SMALL) {
    build()
    details.open = true
  }
  return details
}

/** The bytes come only when somebody asks, because the proxy has to cut them out of the recording. */
export function bytesOf(load: () => Promise<string>): HTMLElement {
  const box = h("div", { class: "bytes" })
  const ask = h("button", { onclick: async () => {
    ask.disabled = true
    ask.textContent = "Reading the bytes"
    try {
      const hex = await load()
      const size = hex.length / 2
      render(box, h("pre", { tabindex: 0, "aria-label": "Raw bytes" }, hexLines(hex, MOST_BYTES)),
        size > MOST_BYTES && h("p", { class: "note" }, `The first ${count(MOST_BYTES, "byte")} of ${size.toLocaleString("en")}.`))
    } catch (error) {
      render(box, h("p", { class: "problem" }, `The bytes cannot be read: ${(error as Error).message}`))
    }
  } }, "Show raw bytes")
  box.append(ask)
  return box
}
