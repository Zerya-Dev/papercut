import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import type { RunFile } from "../protocol.ts"
import { saveDraft } from "../expected.ts"
import { Failure } from "../failure.ts"
import { writeWhole } from "../files.ts"
import { showsNothing } from "../judge.ts"
import { place } from "../reporter.ts"
import { type Script, testSource } from "./script.ts"

/** What a session has done, and how the reference reacted if it took part. */
export interface Played {
  script: Script
  run?: RunFile | undefined
}

/** What the file holds already. Refuses a name that is taken and a file that has something else in it. */
export function readTestFile(path: string, name: string): string | undefined {
  const existing = existsSync(path) ? readFileSync(path, "utf8") : undefined
  if (existing?.includes(`test(${JSON.stringify(name)}`)) throw new Failure("error", `${place(path)} already has a test "${name}", use --title`)
  if (existing !== undefined && !/import \{[^}]*\btest\b[^}]*\} from "mpt"/.test(existing)) {
    throw new Failure("error", `${place(path)} is not a file with mpt tests`)
  }
  return existing
}

/** Writes a script as a test, into a new file or behind the tests of an existing one. */
export function saveTest(path: string, name: string, { script, run }: Played): string {
  const existing = readTestFile(path, name)
  const source = testSource(name, script)
  if (existing === undefined) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `import { test } from "mpt"\n\n${source}`)
  } else writeWhole(path, `${existing.trimEnd()}\n\n${source}`)
  const hasDraft = run?.outcome === "explored" && !showsNothing(run)
  if (hasDraft) saveDraft(path, name, run)
  return `saved "${name}" in ${place(path)}${hasDraft ? `, with a draft of what ${run.engine.engine} did` : ""}`
}
