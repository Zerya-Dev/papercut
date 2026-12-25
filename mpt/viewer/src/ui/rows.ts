import { h, render } from "./dom.ts"

export interface RowList<Row> {
  element: HTMLElement
  show(rows: readonly Row[], selected: string | undefined): void
  /** Scrolls as little as possible, or puts the row near the top when it was out of view. */
  reveal(index: number): void
}

const SPARE = 10
const ABOVE = 2

/** A list of any length in which one row is selected: only the rows in view are in the page. */
export function rowList<Row extends { key: string }>(label: string, draw: (row: Row, before: Row | undefined) => HTMLElement, choose: (row: Row) => void): RowList<Row> {
  const window = h("div", { class: "rows-window" })
  const space = h("div", { class: "rows-space" }, window)
  const element = h("div", { class: "rows", role: "listbox", tabindex: 0, "aria-label": label }, space)
  let rows: readonly Row[] = []
  let selected: string | undefined

  const rowHeight = () => Number.parseFloat(getComputedStyle(element).getPropertyValue("--row")) || 26
  const idOf = (key: string) => `packet_${key.replaceAll(/\s/g, "_")}`

  function update() {
    const height = rowHeight()
    const first = Math.max(0, Math.floor(element.scrollTop / height) - SPARE)
    const last = Math.min(rows.length, Math.ceil((element.scrollTop + element.clientHeight) / height) + SPARE)
    space.style.height = `${rows.length * height}px`
    window.style.transform = `translateY(${first * height}px)`
    render(window, rows.slice(first, last).map((row, index) => {
      const node = draw(row, rows[first + index - 1])
      for (const [name, value] of Object.entries({
        id: idOf(row.key), role: "option", "data-key": row.key, "aria-selected": String(row.key === selected),
        "aria-posinset": String(first + index + 1), "aria-setsize": String(rows.length),
      })) node.setAttribute(name, value)
      return node
    }))
    element.setAttribute("aria-activedescendant", selected === undefined ? "" : idOf(selected))
  }

  function reveal(index: number) {
    if (index < 0) return
    const height = rowHeight()
    const top = index * height
    const { scrollTop, clientHeight } = element
    if (top >= scrollTop && top + height <= scrollTop + clientHeight) return
    const near = Math.abs(top - scrollTop) <= height || Math.abs(top + height - scrollTop - clientHeight) <= height
    element.scrollTop = near ? (top < scrollTop ? top : top + height - clientHeight) : top - ABOVE * height
  }

  element.addEventListener("click", (event) => {
    const key = (event.target as Element).closest<HTMLElement>("[role=option]")?.dataset.key
    const row = rows.find((each) => each.key === key)
    if (row) choose(row)
  })
  element.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const index = rows.findIndex(({ key }) => key === selected)
    const page = Math.max(1, Math.floor(element.clientHeight / rowHeight()) - 1)
    const targets: Record<string, number> = {
      ArrowDown: index + 1, ArrowUp: index - 1, PageDown: index + page, PageUp: index - page, Home: 0, End: rows.length - 1,
    }
    const target = targets[event.key]
    if (target === undefined) return
    event.preventDefault()
    // Otherwise the arrows would also move through the steps of the test.
    event.stopPropagation()
    const next = Math.min(rows.length - 1, Math.max(0, target))
    if (!rows[next]) return
    choose(rows[next])
    reveal(next)
  })
  element.addEventListener("scroll", update, { passive: true })
  new ResizeObserver(update).observe(element)

  return {
    element,
    show(nextRows, nextSelected) {
      rows = nextRows
      selected = nextSelected
      update()
    },
    reveal(index) {
      reveal(index)
      update()
    },
  }
}
