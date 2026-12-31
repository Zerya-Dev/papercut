// A server for the checks that start one as people do.
import { type ChildProcess, spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, rmSync, symlinkSync } from "node:fs"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { setTimeout as sleep } from "node:timers/promises"

export const PATIENCE = 20_000

export async function until(what: string, isDone: () => Promise<boolean>, limit = PATIENCE): Promise<void> {
  for (const deadline = Date.now() + limit; !(await isDone()); await sleep(20)) {
    if (Date.now() > deadline) throw new Error(`${what} did not happen in ${limit / 1000} s`)
  }
}

/** Makes `folder` one where Papercut finds what it has in `repository`. */
export function linkGame(folder: string, repository: string): void {
  mkdirSync(join(folder, ".papercut"), { recursive: true })
  for (const name of [".mc", "packs", ".papercut/minecraft"]) symlinkSync(resolve(repository, name), join(folder, name))
}

export class Server {
  readonly log: string[] = []
  port = 0
  readonly #cwd: string
  readonly #child: ChildProcess
  readonly #exited: Promise<[number | null, string | null]>
  readonly #kill = () => void this.#child.kill("SIGKILL")

  private constructor(program: string, args: string[], cwd: string) {
    this.#cwd = cwd
    this.#child = spawn(program, args, { cwd, stdio: ["ignore", "ignore", "pipe"] })
    this.#exited = once(this.#child, "exit") as Promise<[number | null, string | null]>
    process.on("exit", this.#kill)
  }

  static async start(program: string, args: string[], cwd: string): Promise<Server> {
    const server = new Server(program, args, cwd)
    const lines = createInterface({ input: server.#child.stderr! })
    lines.on("line", (line) => {
      server.log.push(line)
      server.port ||= Number(/ 127\.0\.0\.1:(\d+)/.exec(line)?.[1] ?? 0)
    })
    try {
      await until("the start of the server", async () => server.port > 0 || server.#child.exitCode !== null)
      if (!server.port) throw new Error("the server ended before it was ready")
    } catch (error) {
      console.error(server.log.join("\n"))
      server.discard()
      throw error
    }
    return server
  }

  /** Ends the server as Ctrl-C does, and fails if that is not a clean end. */
  async interrupt(): Promise<void> {
    this.#child.kill("SIGINT")
    const [code, signal] = await Promise.race([this.#exited, sleep(PATIENCE, [null, "it still runs"] as const, { ref: false })])
    if (code !== 0) throw new Error(`Ctrl-C ended the server with ${code ?? signal}`)
  }

  discard(): void {
    this.#kill()
    process.off("exit", this.#kill)
    const recording = / recording to (.+)$/m.exec(this.log.join("\n"))?.[1]
    if (recording) rmSync(resolve(this.#cwd, recording), { force: true })
  }
}
