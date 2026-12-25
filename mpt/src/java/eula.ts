import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { Failure } from "../failure.ts"

const EULA = "https://aka.ms/MinecraftEULA"

const recordPath = (): string => join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "papercut/mc/eula-accepted.json")

export const isEulaAccepted = (): boolean => isAcceptance(recordPath())

/** Stops here unless the owner of this machine has accepted Minecraft's EULA. Nothing in MPT writes the record. */
export function checkEula(): void {
  if (!isEulaAccepted()) {
    const record = recordPath()
    throw new Failure("error", `the Minecraft EULA is not accepted, there is no valid record in ${record}. Only the owner of this machine may accept it, see mpt/java/README.md`)
  }
}

function isAcceptance(record: string): boolean {
  try {
    const { accepted_at: date, eula_url: url } = JSON.parse(readFileSync(record, "utf8")) as Record<string, unknown>
    return Boolean(date) && url === EULA
  } catch {
    return false
  }
}
