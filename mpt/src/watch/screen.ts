import { spawn } from "node:child_process"
import { emitKeypressEvents, type Key } from "node:readline"
import { stripVTControlCharacters, styleText } from "node:util"
import { messageOf } from "../failure.ts"
import { printable } from "../printable.ts"
import { countOutcomes, details, place } from "../reporter.ts"
import { seconds } from "./lines.ts"
import { keyOf, type Watch, type WatchEvent } from "./watch.ts"

const REDRAW = 50
const KEYS = "a all   f failed   t filter by name   enter again   v viewer   q quit"
const BUILD_LINES = 20

interface Actions {
  view(): Promise<string>
  quit(): void
}

/** The live screen for a person. It always shows the last results, also while something is built or broken. */
export function followOnScreen(watch: Watch, { view, quit }: Actions): () => void {
  const { stdin, stdout } = process
  let doing = "starting"
  let isRunning = true
  let last = ""
  let build = ""
  let viewer = ""
  let typed: string | undefined
  let queued = new Set<string>()
  let played = 0
  let logs: string[] = []
  let timer: NodeJS.Timeout | undefined

  const draw = () => {
    clearTimeout(timer)
    timer = undefined
    const width = stdout.columns ?? 80
    const height = stdout.rows ?? 24
    const cut = (line: string) => (stripVTControlCharacters(line).length > width ? `${stripVTControlCharacters(line).slice(0, width - 1)}…` : line)
    const head = [`${styleText("bold", "mpt watch")}  ${watch.engines.map(({ name }) => name).join(", ")}${watch.name === undefined ? "" : `  only "${watch.name}"`}`, ""]
    const foot = [
      "",
      countsOf(watch) + (last && styleText("dim", `  ${last}`)),
      ...(viewer ? [viewer] : []),
      typed === undefined ? `${isRunning ? styleText("yellow", doing) : doing}` : `name: ${typed}_   (enter to filter, empty for all, esc to leave)`,
      styleText("dim", KEYS),
    ]
    const room = Math.max(1, height - head.length - foot.length - 1)
    const body = bodyOf(watch, logs)
    const shown = body.length > room ? [...body.slice(0, room - 1), styleText("dim", `and ${body.length - room + 1} more lines, press v or see mpt test`)] : body
    stdout.write(`\x1b[H\x1b[2J${[...head, ...shown, ...foot].map(cut).join("\r\n")}`)
  }
  const later = () => (timer ??= setTimeout(draw, REDRAW))

  const unlisten = watch.listen((event) => {
    follow(event)
    later()
  })
  function follow(event: WatchEvent): void {
    switch (event.kind) {
      case "round":
        ;[isRunning, played, queued, logs] = [true, 0, new Set(), []]
        doing = event.round.changed.length ? `${event.round.changed.join(", ")} changed` : "starting"
        return
      case "build":
        doing = `building ${event.engine}`
        return
      case "built":
        build = `build ${seconds(event.ms)}`
        doing = `starting ${event.engine}`
        return
      case "queued":
        for (const test of event.tests) queued.add(keyOf(test))
        return
      case "started":
        doing = `${played + 1} of ${queued.size}: ${printable(event.title)}`
        return
      case "finished":
        played++
        return
      case "log":
        logs = [...logs, ...event.text.split("\n")].slice(-BUILD_LINES)
        return
      case "end":
        isRunning = false
        doing = event.status === "stopped" ? "stopped, waiting for a change" : "waiting for a change"
        if (event.status === "done") last = [`${played} played in ${seconds(event.ms)}`, build, new Date().toLocaleTimeString()].filter(Boolean).join(", ")
        build = ""
    }
  }

  const pressed = (text: string | undefined, key: Key) => {
    if (key.ctrl && key.name === "c") return quit()
    if (typed !== undefined) {
      if (key.name === "return") {
        const name = typed
        typed = undefined
        watch.filter(name)
      } else if (key.name === "escape") typed = undefined
      else if (key.name === "backspace") typed = typed.slice(0, -1)
      else if (text && !key.ctrl && text >= " ") typed += text
      return draw()
    }
    if (key.name === "q") quit()
    else if (key.name === "a") watch.all()
    else if (key.name === "f") watch.failed()
    else if (key.name === "return") watch.again()
    else if (key.name === "t") typed = ""
    else if (key.name === "v") {
      viewer = "opening the viewer"
      view().then(
        (url) => {
          viewer = `viewer: ${url}`
          openPage(url)
          later()
        },
        (error: unknown) => {
          viewer = `the viewer did not start: ${messageOf(error)}`
          later()
        },
      )
    }
    draw()
  }

  emitKeypressEvents(stdin)
  stdin.setRawMode(true)
  stdin.on("keypress", pressed)
  stdin.resume()
  stdout.on("resize", draw)
  // The other screen keeps what was in the terminal before.
  stdout.write("\x1b[?1049h\x1b[?25l")
  draw()
  return () => {
    unlisten()
    clearTimeout(timer)
    stdin.off("keypress", pressed)
    stdin.setRawMode(false)
    stdin.pause()
    stdout.off("resize", draw)
    stdout.write(`\x1b[?25h\x1b[?1049l${countsOf(watch)}\n`)
  }
}

function countsOf(watch: Watch): string {
  const entries = watch.visible()
  if (!entries.length) return "no results yet"
  const isGood = watch.isGood
  return styleText(isGood ? "green" : "red", countOutcomes(entries.map(({ report }) => report.outcome)))
}

function bodyOf(watch: Watch, logs: string[]): string[] {
  const lines: string[] = []
  for (const [engine, error] of watch.broken) {
    lines.push(styleText("red", `${engine} cannot be played:`), ...error.split("\n").slice(-BUILD_LINES).map((line) => `  ${line}`), "")
  }
  for (const problem of watch.problems) lines.push(...`error: ${problem}`.split("\n").map((line) => styleText("red", line)), "")
  if (logs.length) lines.push(...logs, "")
  const entries = watch.visible()
  if (watch.broken.size && entries.length) lines.push(styleText("dim", "the last results, from before:"), "")
  for (const entry of entries) {
    const { file, report } = entry
    const title = printable(entry.title)
    const verdict = watch.verdictOf(entry)
    const notes = (report.notes ?? []).map((note) => styleText("dim", `  note: ${note}`))
    if (verdict === "known") lines.push(styleText("dim", `○ ${report.outcome}: ${title} ${place(file)}`), ...notes)
    else if (verdict === "good") lines.push(`${styleText("green", "✓")} ${title} ${styleText("dim", place(file))}`, ...notes)
    else lines.push(`${styleText("red", `✗ ${report.outcome}:`)} ${title} ${styleText("dim", place(file))}`, ...details(report), ...notes, "")
  }
  return lines
}

function openPage(url: string): void {
  const child = spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { stdio: "ignore", detached: true })
  // Without such a program the address on the screen is enough.
  child.on("error", () => {})
  child.unref()
}
