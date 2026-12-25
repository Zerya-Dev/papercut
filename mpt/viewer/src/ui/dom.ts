type Child = Node | string | number | false | null | undefined | Child[]
type Attributes = Record<string, string | number | boolean | undefined | ((event: never) => void)>

const SVG = "http://www.w3.org/2000/svg"

/** Text always goes in as text, never as HTML: run files can hold anything a server sent. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Attributes = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  return fill(document.createElement(tag), attributes, children)
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Attributes = {}, ...children: Child[]): SVGElementTagNameMap[K] {
  return fill(document.createElementNS(SVG, tag), attributes, children)
}

function fill<E extends Element>(element: E, attributes: Attributes, children: Child[]): E {
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === "function") element.addEventListener(name.replace(/^on/, ""), value as (event: Event) => void)
    else if (value === true) element.setAttribute(name, "")
    else if (value !== false && value !== undefined) element.setAttribute(name, String(value))
  }
  element.append(...flat(children))
  return element
}

function flat(children: Child[]): (Node | string)[] {
  return children.flatMap((child) => {
    if (Array.isArray(child)) return flat(child)
    if (child === false || child === null || child === undefined) return []
    return [typeof child === "number" ? String(child) : child]
  })
}

/**
 * Replaces the children that changed and leaves the others alone, with their open menus and half-made clicks. So a handler
 * may only close over things that its element shows, for example in `data-key`. Focus and scroll position stay too.
 */
export function render(target: HTMLElement, ...children: Child[]) {
  const next = flat(children).map((child) => (typeof child === "string" ? document.createTextNode(child) : child))
  for (const node of next) keepCollapsed(target, node)
  const before = [...target.childNodes]
  if (before.length === next.length && next.every((node, index) => before[index]!.isEqualNode(node))) return
  const focused = target.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : undefined
  const { scrollTop } = target
  next.forEach((node, index) => {
    const old = before[index]
    if (!old) target.append(node)
    else if (!old.isEqualNode(node)) old.replaceWith(node)
  })
  for (const old of before.slice(next.length)) old.remove()
  target.scrollTop = scrollTop
  if (focused && !target.contains(document.activeElement)) {
    target.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
  }
}

function keepCollapsed(target: HTMLElement, node: Node) {
  if (!(node instanceof HTMLDetailsElement) || !node.dataset.key) return
  const old = target.querySelector<HTMLDetailsElement>(`details[data-key="${CSS.escape(node.dataset.key)}"]`)
  if (old) node.open = old.open
}
