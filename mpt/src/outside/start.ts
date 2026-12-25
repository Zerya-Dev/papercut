import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { dirname, join, resolve } from "node:path"
import { gzipSync } from "node:zlib"
import { type Description, filesOf, MINECRAFT } from "./describe.ts"
import { emptyWorld } from "./empty-world.ts"
import { nbtFile } from "./nbt.ts"

interface StartOptions {
  start?: string[] | undefined
  /** After a restart the world in the folder is the one that the test left. */
  keepsWorld?: boolean
}

/** Fills the work folder and returns the command that starts the server in it. */
export function prepareStart(
  description: Description, name: string, workdir: string, port: number, { start = description.start, keepsWorld = false }: StartOptions = {},
): string[] {
  const fill = (text: string): string =>
    text
      .replaceAll("{port}", String(port))
      .replaceAll("{files}", filesOf(name, description))
      .replaceAll("{mc}", resolve(MINECRAFT))
  const write = (path: string, content: string | Buffer): void => {
    const target = join(workdir, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }

  for (const [path, content] of Object.entries(description.files ?? {})) {
    write(path, `${fill(Array.isArray(content) ? content.join("\n") : content)}\n`)
  }
  if (description.emptyWorld && !keepsWorld) {
    const { world_version } = JSON.parse(readFileSync(join(MINECRAFT, "src/version.json"), "utf8"))
    for (const [path, content] of Object.entries(emptyWorld(description.minecraft, world_version))) write(path, gzipSync(nbtFile(content)))
  }
  return start.map(fill)
}

export function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => resolve(port))
    })
  })
}
