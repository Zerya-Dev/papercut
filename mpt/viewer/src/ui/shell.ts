import { h } from "./dom.ts"

const NARROWEST = 260
const STEP = 24

/** The tests on the left, what is open on the right, and a line between them that moves. A phone shows one at a time. */
export function shell(side: HTMLElement, main: HTMLElement): HTMLElement[] {
  const root = document.documentElement
  const widest = () => Math.max(NARROWEST, innerWidth * 0.6)
  const resize = (width: number) => {
    const next = Math.round(Math.min(widest(), Math.max(NARROWEST, width)))
    root.style.setProperty("--side", `${next}px`)
    divider.setAttribute("aria-valuenow", String(next))
    localStorage.setItem("side", String(next))
  }
  const divider = h("div", { class: "divider", role: "separator", "aria-orientation": "vertical", "aria-label": "Width of the test list", tabindex: 0 })
  divider.addEventListener("pointerdown", (event) => {
    divider.setPointerCapture(event.pointerId)
    event.preventDefault()
  })
  divider.addEventListener("pointermove", (event) => {
    if (divider.hasPointerCapture(event.pointerId)) resize(event.clientX)
  })
  divider.addEventListener("keydown", (event) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!direction) return
    event.stopPropagation()
    resize(side.offsetWidth + direction * STEP)
  })
  const saved = Number(localStorage.getItem("side"))
  if (saved) resize(saved)
  side.classList.add("side")
  main.classList.add("main")
  return [side, divider, main]
}

/** Which of the two a phone shows. */
export function showScreen(screen: "tests" | "detail") {
  document.body.dataset.screen = screen
}
