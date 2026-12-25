import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import type { RunFile } from "../protocol.ts"
import { type Expected, expectedPath, readExpected } from "../expected.ts"
import { Failure } from "../failure.ts"

/** Which tests give the recorded result on plain vanilla without a driver. Written by calibrate.ts. */
export interface Trust {
  about: string
  minecraft: string
  runs: number
  /** By test file and name. */
  tests: Record<string, Record<string, Verdict>>
}

export interface Verdict {
  /** The recorded result this was checked against. */
  expected: string
  /** Why the test needs a driver. Without it, commands are enough. */
  needsDriver?: string
  /** How often it was tried, if not as often as the others. */
  runs?: number
}

const FILE = "without-driver.json"

export const trustPath = (folder: string): string => join(folder, FILE)

export function fingerprint(expected: Expected): string {
  return createHash("sha256").update(JSON.stringify(expected)).digest("hex").slice(0, 16)
}

/** Refuses a test on a server without a driver, unless plain vanilla has shown that commands are enough for it. */
export function requireTrust({ file, name }: RunFile["test"], engine: string): void {
  // Calibrating asks exactly this question.
  if (process.env.MPT_CALIBRATE) return
  const expected = readExpected(expectedPath(file)).get(name)
  if (!expected) return
  const verdict = readTrust(dirname(file))?.tests[basename(file)]?.[name]
  const verify = `To verify it: just mpt-calibrate ${basename(file).replace(/\.test\.ts$/, "")}`
  if (!verdict) {
    throw new Failure("unsupported", `Not available on ${engine} yet. This test has not been verified without the MPT driver. ${verify}`)
  }
  if (verdict.needsDriver) {
    throw new Failure("unsupported", `Not available on ${engine}. This test needs the MPT driver: vanilla without it does not reproduce the recorded result (${verdict.needsDriver}).`)
  }
  if (verdict.expected !== fingerprint(expected)) {
    throw new Failure("unsupported", `Not available on ${engine} yet. This test was recorded again and has not been verified without the MPT driver since. ${verify}`)
  }
}

export function readTrust(folder: string): Trust | undefined {
  const path = trustPath(folder)
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Trust) : undefined
}
