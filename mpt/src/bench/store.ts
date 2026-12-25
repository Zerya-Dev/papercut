import { createHash } from "node:crypto"
import { globSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Engine } from "../engines.ts"
import { Failure } from "../failure.ts"
import { writeWhole } from "../files.ts"
import type { BenchFile } from "./result.ts"

const FOLDER = ".mpt/bench"

export const pathOf = (project: string, file: BenchFile): string => join(project, FOLDER, `${file.started.replace(/[:.]/g, "-")}.json`)

export function save(path: string, file: BenchFile): void {
  writeWhole(path, `${JSON.stringify(file, undefined, 1)}\n`)
}

export function findUnfinished(project: string): { file: BenchFile; path: string } {
  for (const name of globSync("*.json", { cwd: join(project, FOLDER) }).sort().reverse()) {
    const path = join(project, FOLDER, name)
    const file = JSON.parse(readFileSync(path, "utf8")) as BenchFile
    if (file.fingerprint && !file.isEnded && file.played > 0) return { file, path }
  }
  throw new Failure("error", `no run in ${join(project, FOLDER)} stopped before its end`)
}

/** Of the programs that start the servers and of the scenes: rounds from before a change do not fit those after it. */
export function fingerprint(engines: readonly Engine[], scenes: readonly string[]): string {
  const hash = createHash("sha256")
  for (const { name, server, cwd, description } of engines) {
    hash.update(`${name}\0`)
    const files = [...server.map((part) => resolve(cwd, part)), ...(description ? [description] : [])]
    for (const file of files) if (isFile(file)) hash.update(readFileSync(file))
  }
  for (const scene of scenes) hash.update(readFileSync(scene))
  return hash.digest("hex").slice(0, 16)
}

const isFile = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false
