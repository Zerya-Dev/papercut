import { h, render } from "./dom.ts"
import { stateMark } from "./words.ts"

export interface Item {
  name: string
  isOn: boolean
  /** What stands in its way, or takes time. */
  note?: string | undefined
  isProblem?: boolean | undefined
}

export interface Menu {
  element: HTMLElement
  show(title: string, items: readonly Item[]): void
  openedBy(button: HTMLButtonElement): void
  toggle(button: HTMLElement): void
  close(): void
}

/** A list of things to choose, which opens below a button. `role` says whether none, one or several can be on. */
export function menu(role: "menuitem" | "menuitemradio" | "menuitemcheckbox", choose: (name: string) => void): Menu {
  const element = h("div", { class: "menu", popover: "auto", role: "menu", onkeydown: (event: KeyboardEvent) => {
    const direction = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!direction) return
    event.preventDefault()
    const items = [...element.querySelectorAll("button")]
    items[(items.indexOf(document.activeElement as HTMLButtonElement) + direction + items.length) % items.length]?.focus()
  } })
  const isOpen = () => element.matches(":popover-open")
  const open = (button: HTMLElement) => {
    element.showPopover()
    const { left, bottom } = button.getBoundingClientRect()
    element.style.left = `${Math.max(8, Math.min(left, innerWidth - element.offsetWidth - 8))}px`
    element.style.top = `${bottom + 4}px`
    element.style.maxHeight = `${innerHeight - bottom - 12}px`
    ;(element.querySelector<HTMLElement>("[aria-checked=true]") ?? element.querySelector("button"))?.focus()
  }
  return {
    element,
    show(title, items) {
      element.setAttribute("aria-label", title)
      render(element, h("p", { class: "note" }, title), items.map(({ name, isOn, note, isProblem }) =>
        h("button", { role, "data-key": `choose ${name}`, ...(role !== "menuitem" && { "aria-checked": String(isOn) }), onclick: () => choose(name) },
          role !== "menuitem" && h("span", { class: "tick" }, isOn && stateMark("pass", "On")), h("span", {}, name), note !== undefined && h("span", { class: `note${isProblem ? " problem" : ""}` }, note))))
    },
    openedBy(button) {
      button.setAttribute("aria-haspopup", "menu")
      element.addEventListener("toggle", () => button.setAttribute("aria-expanded", String(isOpen())))
    },
    toggle: (button) => (isOpen() ? element.hidePopover() : open(button)),
    close: () => element.hidePopover(),
  }
}

/** The browser closes an open list as soon as the pointer goes down on its button, and the click must not open it again. */
export function onPress(button: HTMLButtonElement, list: Menu, press: () => void) {
  let wasOpen = false
  button.addEventListener("pointerdown", () => (wasOpen = list.element.matches(":popover-open")))
  button.addEventListener("click", () => {
    if (!wasOpen) press()
    wasOpen = false
  })
}
