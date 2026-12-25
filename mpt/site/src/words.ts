import { OUTCOME_HELP, STATE_WORDS } from "@mpt/viewer/embed"
import type { Result, Server } from "../shared/results.ts"

export const wordOf = (result: Result): string => STATE_WORDS[result]

export const helpOf = (result: Result): string => (result === "not-run" ? "No result. Not counted as a pass." : OUTCOME_HELP[result])

export const dateOf = (iso: string): string => `${new Date(iso).toISOString().slice(0, 16).replace("T", " ")} UTC`

export function driverOf({ driver }: Pick<Server, "driver">): string {
  if (driver === undefined) return "unknown"
  return driver ? "driver" : "commands"
}

export const versionOf = ({ versions }: Pick<Server, "versions">): string => versions.join(", ") || "unknown version"
