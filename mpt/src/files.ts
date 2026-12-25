import { existsSync, globSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import type { RunFile } from "./protocol.ts"
import { Failure } from "./failure.ts"

/** Readers and parallel runs see the old file or the new one, never a half. */
export function writeWhole(path: string, content: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true })
  const partial = `${path}.${process.pid}.partial`
  writeFileSync(partial, content)
  renameSync(partial, path)
}

/** The repository around a folder, or the folder itself. Its `.mpt` holds everything a run leaves behind. */
export function projectOf(folder: string): string {
  for (let current = folder; ; current = dirname(current)) {
    if (existsSync(join(current, ".git"))) return current
    if (current === dirname(current)) return folder
  }
}

const isScene = (path: string): boolean => /\.[cm]?tsx?$/.test(path)

/** `from` is a folder with tests, or one scene file of any name. */
export const scenesOf = (from: string): { root: string; include: string } =>
  isScene(from) ? { root: resolve(dirname(from)), include: basename(from) } : { root: resolve(from), include: "**/*.test.ts" }

/** The test files that Vitest will find. `parts` are paths or parts of paths. */
export function testFiles(from: string, parts: readonly string[] = []): string[] {
  const { root, include } = scenesOf(from)
  const files = globSync(include, { cwd: root }).map((file) => join(root, file))
  return parts.length === 0 ? files : files.filter((file) => parts.some((part) => file.includes(part)))
}

export const slug = (text: string): string => text.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80)

/** The latest run of a test on an engine has one fixed place. */
export function runFilePath(project: string, test: RunFile["test"], engine: string): string {
  const file = relative(project, test.file)
  const folder = file.startsWith("..") ? basename(file) : file
  return join(project, ".mpt/runs", folder.replace(/(\.test)?\.[cm]?tsx?$/, ""), `${slug(test.name)}.${engine}.json`)
}

export function readRun(path: string): RunFile {
  const file = JSON.parse(readFileSync(path, "utf8")) as RunFile
  if (file.format !== 1) throw new Failure("error", `${path} is not a run file of format 1`)
  return file
}
