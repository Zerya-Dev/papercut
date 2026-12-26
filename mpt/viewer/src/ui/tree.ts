import type { State } from "../model/catalog.ts"
import { h, render } from "./dom.ts"
import { BROKEN } from "../model/list.ts"
import { icon, STATE_WORDS, stateMark } from "./words.ts"

export interface TreeRow {
  key: string
  level: number
  name: string
  state: State
  /** One for each column. */
  states: State[]
  /** Whether `state`, and each of `states`, is from older code. */
  isOld?: boolean
  areOld?: boolean[]
  /** What each of `states` means in words. */
  labels?: string[]
  /** A few words at the end, such as how many tests are inside. */
  note?: string
  /** Only for rows with other rows inside. */
  expanded?: boolean
  /** What the row does not say itself. */
  title?: string | (() => string)
  /** A button that shows when the row is under the pointer, or always while nothing in it has run. */
  run?: string
}

export interface TreeActions {
  open(key: string): void
  toggle(key: string, expanded: boolean): void
  run?(key: string): void
}

export interface Tree {
  element: HTMLElement
  show(columns: readonly string[], rows: readonly TreeRow[], current: string | undefined): void
  focus(): void
}

const SPARE = 12

/** A list of any length: only the rows in view are in the page. `withSum` puts one mark for all columns before the name. */
export function treeView(actions: TreeActions, { withSum = true } = {}): Tree {
  const head = h("div", { class: "tree-head", "aria-hidden": "true" })
  const window = h("div", { class: "tree-window" })
  const space = h("div", { class: "tree-space" }, window)
  const list = h("div", { class: "tree-list", role: "tree", tabindex: 0, "aria-label": "Tests" }, space)
  const element = h("div", { class: "tree" }, head, list)
  let columns: readonly string[] = []
  let rows: readonly TreeRow[] = []
  let current: string | undefined
  /** Where the keyboard is. */
  let cursor: string | undefined

  let height = 26
  let visible = 0
  let from = 0
  let drawn = new Map<string, HTMLElement>()

  function measure() {
    height = Number.parseFloat(getComputedStyle(element).getPropertyValue("--row")) || 26
    visible = Math.ceil(list.clientHeight / height)
  }

  const firstRow = () => Math.max(0, Math.floor(list.scrollTop / height) - SPARE)

  /** Rows that look the same stay in the page, with a half-made click on them. */
  function draw() {
    from = firstRow()
    space.style.height = `${rows.length * height}px`
    place((each, old) => {
      const next = row(each)
      return old?.isEqualNode(next) ? old : next
    })
    list.setAttribute("aria-activedescendant", cursor === undefined ? "" : idOf(cursor))
  }

  function scrolled() {
    if (Math.abs(firstRow() - from) < SPARE / 2) return
    from = firstRow()
    place((each, old) => old ?? row(each))
  }

  function place(make: (row: TreeRow, old: HTMLElement | undefined) => HTMLElement) {
    drawn = new Map(rows.slice(from, from + visible + 2 * SPARE + 1).map((each) => [each.key, make(each, drawn.get(each.key))]))
    window.style.transform = `translateY(${from * height}px)`
    const nodes = new Set<Element>(drawn.values())
    for (const old of [...window.children]) if (!nodes.has(old)) old.remove()
    // A row that leaves the page, even for a moment, loses the click that began on it.
    let next = window.firstElementChild
    for (const node of nodes) {
      if (node === next) next = next.nextElementSibling
      else window.insertBefore(node, next)
    }
  }

  const idOf = (key: string) => `row ${key}`.replaceAll(/\s/g, "_")

  function row({ key, level, name, state, states, isOld, areOld, labels, note, expanded, run }: TreeRow): HTMLElement {
    return h("div", {
      class: `tree-row level-${level}${expanded === undefined ? "" : " parent"}${BROKEN.includes(state) ? ` ${state === "flaky" ? "flaky" : "broken"}` : ""}${state === "not-run" ? " not-run" : ""}${key === cursor ? " cursor" : ""}`,
      id: idOf(key),
      role: "treeitem",
      "data-key": key,
      "aria-level": level + 1,
      "aria-selected": String(key === current),
      ...(expanded !== undefined && { "aria-expanded": String(expanded) }),
    },
    expanded !== undefined && h("span", { class: "twist", "aria-hidden": "true" }),
    (withSum || columns.length === 0) && stateMark(state, undefined, isOld),
    h("span", { class: "name" }, name),
    run !== undefined && h("button", { class: "run", tabindex: -1, "data-run": key, title: run, "aria-label": run }, icon("play")),
    note !== undefined && h("span", { class: "row-note" }, note),
    states.map((each, index) => {
      const label = labels?.[index] ?? `${columns[index]}: ${STATE_WORDS[each].toLowerCase()}`
      return h("span", { class: "cell", title: label }, stateMark(each, label, areOld?.[index]))
    }))
  }

  function reveal(key: string | undefined) {
    const index = rows.findIndex((each) => each.key === key)
    if (index < 0) return
    const top = index * height
    if (top < list.scrollTop) list.scrollTop = top
    else if (top + height > list.scrollTop + list.clientHeight) list.scrollTop = top + height - list.clientHeight
  }

  function activate(key: string) {
    const found = rows.find((each) => each.key === key)
    if (!found) return
    cursor = key
    if (found.expanded === undefined) {
      actions.open(key)
      // From now on the arrows move through the steps of the test.
      list.blur()
    }
    else actions.toggle(key, !found.expanded)
  }

  list.addEventListener("click", (event) => {
    const target = event.target as Element
    const run = target.closest<HTMLElement>("[data-run]")?.dataset.run
    if (run !== undefined) return actions.run?.(run)
    const key = target.closest<HTMLElement>(".tree-row")?.dataset.key
    if (key !== undefined) activate(key)
  })
  // On the list and not on the row, which must stay the same between the press and the release of a click.
  list.addEventListener("pointerover", (event) => {
    const element = (event.target as Element).closest<HTMLElement>(".tree-row")
    const found = rows.find(({ key }) => key === element?.dataset.key)
    const name = element?.querySelector<HTMLElement>(".name")
    const isCut = name && (name.scrollWidth > name.clientWidth || name.scrollHeight > name.clientHeight + 1)
    list.title = [isCut && found?.name, typeof found?.title === "function" ? found.title() : found?.title].filter(Boolean).join("\n")
  })
  list.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const index = rows.findIndex((each) => each.key === cursor)
    const at = rows[index]
    const page = Math.max(1, Math.floor(list.clientHeight / height) - 1)
    const go = (to: number) => {
      cursor = rows[Math.min(rows.length - 1, Math.max(0, to))]?.key
      reveal(cursor)
      draw()
    }
    const keys: Record<string, () => void> = {
      ArrowDown: () => go(index + 1),
      ArrowUp: () => go(index < 0 ? 0 : index - 1),
      PageDown: () => go(index + page),
      PageUp: () => go(index - page),
      Home: () => go(0),
      End: () => go(rows.length - 1),
      Enter: () => cursor !== undefined && activate(cursor),
      " ": () => cursor !== undefined && activate(cursor),
      ArrowRight: () => (at?.expanded === false ? actions.toggle(at.key, true) : go(index + 1)),
      ArrowLeft: () => {
        if (at?.expanded) return actions.toggle(at.key, false)
        go(rows.findLastIndex((each, before) => before < index && each.level < (at?.level ?? 0)))
      },
    }
    const handler = keys[event.key]
    if (!handler) return
    event.preventDefault()
    // Otherwise the arrows would also move through the ticks.
    event.stopPropagation()
    handler()
  })
  list.addEventListener("focus", () => {
    cursor ??= current ?? rows[0]?.key
    draw()
  })
  list.addEventListener("scroll", scrolled, { passive: true })
  new ResizeObserver(() => {
    measure()
    draw()
  }).observe(list)

  return {
    element,
    show(nextColumns, nextRows, nextCurrent) {
      const moved = nextCurrent !== current
      columns = nextColumns
      rows = nextRows
      current = nextCurrent
      if (moved && current !== undefined) cursor = current
      if (cursor !== undefined && !rows.some(({ key }) => key === cursor)) cursor = current
      element.style.setProperty("--columns", String(columns.length))
      head.hidden = columns.length === 0
      render(head, columns.map((name) => h("span", { class: "column", title: name }, h("span", {}, name))))
      draw()
      if (moved) {
        reveal(current)
        scrolled()
      }
    },
    focus: () => list.focus(),
  }
}

/** The state of several results in one mark. What nobody could run does not hide that the others passed. */
export function together(states: readonly State[]): State {
  const order: State[] = ["running", "queued", ...BROKEN, "pass", "recorded", "explored", "unsupported", "not-run"]
  return order.find((state) => states.includes(state)) ?? "not-run"
}
