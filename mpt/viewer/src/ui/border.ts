import { h } from "./dom.ts"

const STEP = 24

export interface Border {
  /** What it is called for people who hear the page, and where its size is remembered. */
  label: string
  name: string
  /** Whether the line stands or lies. */
  line: "standing" | "lying"
  /** The area whose size it changes, and the edge of the area that the line is on. */
  area: HTMLElement
  edge: "start" | "end"
  /** Gets the size as `--name`. The style sheet has the usual size and keeps it within what fits. */
  root: HTMLElement
  /** Of the area, when it is not all there is to resize. */
  size?: () => number
  least: number
  most: () => number
  /** How many areas of this size lie before the line, when it is more than one. */
  parts?: () => number
  resized?: () => void
}

/** A line between two areas that moves. A double click or Enter gives the usual size back. */
export function border({ label, name, line, area, edge, root, size: sizeNow, least, most, parts = () => 1, resized }: Border): HTMLElement {
  const key = `size ${name}`
  const isStanding = line === "standing"
  const place = (event: PointerEvent) => (isStanding ? event.clientX : event.clientY)
  const size = sizeNow ?? (() => (isStanding ? area.offsetWidth : area.offsetHeight))
  const tell = () => {
    element.setAttribute("aria-valuemin", String(least))
    element.setAttribute("aria-valuemax", String(Math.round(Math.max(least, most()))))
    element.setAttribute("aria-valuenow", String(Math.round(size())))
  }
  const set = (wanted: number | undefined) => {
    if (wanted === undefined) {
      root.style.removeProperty(`--${name}`)
      localStorage.removeItem(key)
    } else {
      const next = Math.round(Math.max(least, Math.min(most(), wanted)))
      root.style.setProperty(`--${name}`, `${next}px`)
      localStorage.setItem(key, String(next))
    }
    resized?.()
    tell()
  }

  const element = h("div", {
    class: `border ${line}`, "data-border": name, role: "separator", tabindex: 0,
    "aria-orientation": isStanding ? "vertical" : "horizontal", "aria-label": label, title: "Drag to resize, double click for the usual size",
  })
  let grip: { place: number; size: number } | undefined
  element.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return
    element.setPointerCapture(event.pointerId)
    event.preventDefault()
    element.focus({ focusVisible: false } as FocusOptions)
    grip = { place: place(event), size: size() }
  })
  element.addEventListener("pointermove", (event) => {
    if (!grip || place(event) === grip.place) return
    set(grip.size + (place(event) - grip.place) * (edge === "end" ? 1 : -1) / parts())
  })
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) element.addEventListener(end, () => (grip = undefined))
  element.addEventListener("dblclick", () => set(undefined))
  element.addEventListener("focus", tell)
  element.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const direction = new Map(isStanding ? [["ArrowLeft", -1], ["ArrowRight", 1]] : [["ArrowUp", -1], ["ArrowDown", 1]]).get(event.key)
    if (direction === undefined && event.key !== "Enter") return
    event.preventDefault()
    event.stopPropagation()
    set(direction === undefined ? undefined : size() + direction * STEP * (edge === "end" ? 1 : -1))
  })
  const saved = Number(localStorage.getItem(key))
  if (saved) root.style.setProperty(`--${name}`, `${saved}px`)
  return element
}
