import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { checkEula } from "../java/eula.ts"
import { filesOf, nameOf, readDescription } from "./describe.ts"

// Run as a program: downloads a server once, checks it against its checksum and prepares it.
const file = process.argv[2]!
const description = readDescription(file)
const target = filesOf(nameOf(file), description)

if (description.eula) checkEula()
if (description.downloads && !existsSync(target)) build()

function build(): void {
  mkdirSync(dirname(target), { recursive: true })
  // Everyone builds in a folder of their own, and the first one to finish wins.
  const work = mkdtempSync(`${target}.partial-`)
  try {
    for (const { url, to, sha256, sha1, executable, bytes } of description.downloads ?? []) {
      const [algorithm, expected] = sha256 ? ["sha256", sha256] : ["sha1", sha1]
      console.error(`downloading ${url}${bytes ? `, ${Math.round(bytes / 1e6)} MB` : ""}`)
      const data = download(url)
      const actual = createHash(algorithm!).update(data).digest("hex")
      if (actual !== expected) {
        console.error(`the file at ${url} is not the build "${description.version}" that ${basename(file)} pins, so MPT does not run it (see "Pinned builds" in mpt/engines/README.md)`)
        process.exitCode = 1
        return
      }
      const path = join(work, to)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, data)
      if (executable) chmodSync(path, 0o755)
    }
    const [program, ...args] = description.prepare ?? []
    if (program) execFileSync(program, args, { cwd: work, stdio: ["ignore", 2, 2] })
    if (!existsSync(target)) renameSync(work, target)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function download(url: string): Buffer {
  // curl follows the proxy settings of the machine, which fetch in Node does not.
  return execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--user-agent", "mpt", url], {
    maxBuffer: 1024 ** 3,
    stdio: ["ignore", "pipe", 2],
  })
}
