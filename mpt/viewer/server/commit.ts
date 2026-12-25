import { execFile } from "node:child_process"
import { promisify } from "node:util"
import type { Commit } from "../shared/api.ts"

const run = promisify(execFile)

/** The commit that a folder has checked out, or nothing when it is not in a repository. */
export async function commitOf(folder: string): Promise<Commit | undefined> {
  const git = async (...args: string[]) => (await run("git", ["-C", folder, ...args], { maxBuffer: Infinity })).stdout.trim()
  try {
    const [log, changes] = await Promise.all([git("log", "-1", "--format=%h %ct"), git("status", "--porcelain")])
    const [hash, seconds] = log.split(" ") as [string, string]
    return { hash, made: Number(seconds) * 1000, isDirty: changes !== "" }
  } catch {
    return undefined
  }
}
