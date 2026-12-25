import { border } from "./border.ts"

const NARROWEST = 260

/** The tests on the left, what is open on the right, and a line between them that moves. A phone shows one at a time. */
export function shell(side: HTMLElement, main: HTMLElement): HTMLElement[] {
  side.classList.add("side")
  main.classList.add("main")
  return [side, border({
    label: "Width of the test list", name: "side", line: "standing", area: side, edge: "end",
    root: document.documentElement, least: NARROWEST, most: () => innerWidth * 0.6,
  }), main]
}

/** Which of the two a phone shows. */
export function showScreen(screen: "tests" | "detail") {
  document.body.dataset.screen = screen
}
