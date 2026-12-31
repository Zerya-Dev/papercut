import { printable } from "../printable.ts"
import { countOutcomes, details, place } from "../reporter.ts"
import type { Entry, Round, Watch } from "./watch.ts"

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`

const isSame = (a: Entry, b: Entry | undefined): boolean => a.report.outcome === b?.report.outcome && a.report.reason === b.report.reason

/** One line for each change, for agents and logs. `changed` hears the exit code of the first round that a save started. */
export function followAsText(watch: Watch, changed?: (code: number) => void): () => void {
  let played = 0
  let isWaiting = false
  let wasBroken = false
  return watch.listen((event) => {
    switch (event.kind) {
      case "round":
        played = 0
        if (event.round.changed.length) console.log(`changed: ${event.round.changed.join(", ")}`)
        return
      case "built":
        console.log(event.error === undefined ? `built ${event.engine} in ${seconds(event.ms)}` : `build failed: ${event.engine}, in ${seconds(event.ms)}`)
        return
      case "finished": {
        const { entry, before } = event
        played++
        const { outcome, notes = [] } = entry.report
        for (const note of notes) if (!before?.report.notes?.includes(note)) console.log(`note: ${note}`)
        const verdict = watch.verdictOf(entry)
        if (isSame(entry, before) || (!before && verdict !== "bad")) return
        console.log(`${before && before.report.outcome !== outcome ? `${before.report.outcome} -> ` : ""}${outcome}: ${printable(entry.title)} (${place(entry.file)})`)
        if (verdict === "bad") console.log(details(entry.report).join("\n"))
        return
      }
      case "problem":
        console.log(`error: ${event.text}`)
        return
      case "log":
        console.log(event.text)
        return
      case "end":
        return end(event.round, event.status, event.ms)
    }
  })

  function expected(): string {
    const known = watch.visible().filter((entry) => watch.verdictOf(entry) === "known")
    const failing = known.filter(({ report }) => report.outcome === "fail").length
    const unsupported = known.length - failing
    return `${unsupported ? `, ${unsupported} unsupported as expected` : ""}${failing ? `, ${failing} fail as expected` : ""}`
  }

  function end(round: Round, status: string, ms: number): void {
    if (status === "stopped") return console.log("stopped, because something changed")
    if (status === "broken") for (const error of watch.broken.values()) console.log(error)
    else console.log(played ? `${countOutcomes(watch.visible().map(({ report }) => report.outcome))} after ${seconds(ms)}, ${played} played${expected()}` : "no test ran")
    if (changed && round.cause === "save") return changed(status === "done" && played > 0 && watch.isGood ? 0 : 1)
    if (!isWaiting || wasBroken !== (status === "broken")) console.log("waiting for a change")
    isWaiting = true
    wasBroken = status === "broken"
  }
}
