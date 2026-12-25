import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { Failure } from "../src/failure.ts"

export const COMMIT = "da7cd451e5cab667f3ffc70d94c5cbf28d6349d9"
const URL = `https://codeload.github.com/FlintTestMC/FlintBenchmark/tar.gz/${COMMIT}`
/** Over the tests and not over the archive, because GitHub may pack the same commit differently. */
const DIGEST = "7a712d2f8e278b89830c77d268e08d480c9f090f0b4873feae11a28eccc7b07c"

/** The folder with Flint's tests. The first call downloads them, about 1 MB, and later ones find them in `.mpt`. */
export function flintTests(project: string): string {
  const folder = join(project, ".mpt/flint", COMMIT)
  if (!existsSync(folder)) download(folder)
  return join(folder, "tests")
}

function download(folder: string): void {
  mkdirSync(dirname(folder), { recursive: true })
  const partial = mkdtempSync(`${folder}.partial-`)
  try {
    const archive = join(partial, "flint.tar.gz")
    command("curl", ["-fsSL", "--retry", "2", "-o", archive, URL])
    command("tar", ["-xzf", archive, "-C", partial, "--strip-components=1"])
    rmSync(archive)
    const digest = digestOf(join(partial, "tests"))
    if (digest !== DIGEST) throw new Failure("error", `Flint's tests have the digest ${digest}, not ${DIGEST}`)
    // Another run may have finished first, and then its folder is as good.
    if (!existsSync(folder)) renameSync(partial, folder)
  } finally {
    rmSync(partial, { recursive: true, force: true })
  }
}

function command(program: string, args: string[]): void {
  const { status, stderr, error } = spawnSync(program, args, { encoding: "utf8" })
  if (status !== 0) throw new Failure("error", `cannot download Flint's tests: ${program}: ${(error?.message ?? stderr).trim()}`)
}

export const testPaths = (folder: string): string[] => globSync("**/*.json", { cwd: folder }).sort()

function digestOf(folder: string): string {
  const hash = createHash("sha256")
  for (const path of testPaths(folder)) hash.update(`${path}\0`).update(readFileSync(join(folder, path))).update("\0")
  return hash.digest("hex")
}
