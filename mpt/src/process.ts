import { spawn, type ChildProcess } from "node:child_process"
import type { Duplex, Readable, Writable } from "node:stream"

// The kernel closes descriptor 3 however the runner dies, even by SIGKILL. The shell then kills the whole process
// group, which also catches a JVM behind a wrapper script.
const SUPERVISOR = `
set -m
{ trap : TERM; "$@" 3<&-; echo "$?" >&3; } &
job=$!
exec 2>/dev/null
trap '' HUP INT TERM PIPE
# A JVM needs a moment to give its memory back. Zombies are only waiting for an init that may not collect them.
alive() { kill -0 -- "-$job" && ps -A -o pgid= -o stat= | grep -Eq "^ *$job +([^Z]|Z[^ ]*l)"; }
end() {
  kill -9 -- "-$job"
  wait "$job"
  tries=0
  while alive && [ "$tries" -lt 250 ]; do tries=$((tries + 1)); sleep 0.02; done
}
while read -r order <&3; do
  if [ "$order" = kill ]; then end; echo killed >&3; else kill -TERM -- "-$job"; fi
done
end
[ -z "$MPT_REMOVE" ] || rm -rf -- "$MPT_REMOVE"
[ "$tries" -lt 250 ]
`

const KEPT_LINES = 500

export interface Command {
  command: string[]
  cwd: string
  env?: Record<string, string>
  /** A folder to remove once the process is gone. */
  remove?: string
  /** Gets what the command writes to its error output, as it comes. */
  onOutput?(text: string): void
}

/** A process that never outlives this one, together with everything it started. */
export class Supervised {
  readonly stdin: Writable
  readonly stdout: Readable
  /** The exit code of the command, "killed" after `kill`, or `undefined` when it was stopped by us. */
  readonly exited: Promise<string | undefined>
  /** Resolves when the command has ended and all of its output is in the log. */
  readonly closed: Promise<void>
  readonly #shell: ChildProcess
  readonly #control: Duplex
  readonly #command: string
  readonly #gone: Promise<number | null>
  readonly #log: string[] = []
  #hasEnded = false

  constructor({ command, cwd, env, remove, onOutput }: Command) {
    this.#command = command.join(" ")
    this.#shell = spawn("bash", ["-c", SUPERVISOR, "mpt-supervisor", ...command], {
      cwd,
      env: { ...process.env, ...env, MPT_REMOVE: remove ?? "" },
      detached: true,
      stdio: ["pipe", "pipe", "pipe", "pipe"],
    })
    this.stdin = this.#shell.stdin!
    this.stdout = this.#shell.stdout!
    this.#control = this.#shell.stdio[3] as Duplex
    this.stdin.on("error", () => {})
    this.#control.on("error", () => {})
    this.#keep(this.#shell.stderr!)
    if (onOutput) this.#shell.stderr!.on("data", onOutput)
    this.#gone = new Promise((resolve) => {
      this.#shell.once("exit", resolve)
      this.#shell.once("error", () => resolve(0))
    })
    this.closed = new Promise((resolve) => {
      this.#shell.once("close", () => resolve())
      this.#shell.once("error", () => resolve())
    })
    this.exited = new Promise((resolve) => {
      this.#control.once("data", (code: Buffer) => resolve(code.toString().trim()))
      this.#shell.once("error", (error) => resolve(error.message))
      this.#shell.once("exit", () => resolve(undefined))
    })
    void this.exited.then(() => (this.#hasEnded = true))
  }

  /** Puts standard output into the log. Without this, or a reader, a chatty process would block. */
  logOutput(): void {
    this.#keep(this.stdout)
  }

  /** The shell around the command. */
  get pid(): number {
    return this.#shell.pid!
  }

  get hasEnded(): boolean {
    return this.#hasEnded
  }

  get log(): string[] {
    return this.#log
  }

  /** Asks the command to end by itself. */
  terminate(): void {
    this.#control.write("terminate\n")
  }

  /** Ends the command without a chance to do anything more, as a crash or a power cut would. Its folder stays. */
  async kill(): Promise<void> {
    this.#control.write("kill\n")
    await this.exited
  }

  /** Resolves when the process and everything it started are gone. */
  async stop(): Promise<void> {
    this.#control.destroy()
    if (await this.#gone) throw new Error(`still running although it was killed: ${this.#command}`)
  }

  #keep(stream: Readable): void {
    let rest = ""
    stream.setEncoding("utf8")
    stream.on("data", (chunk: string) => {
      const lines = (rest + chunk).split("\n")
      rest = lines.pop()!
      this.#log.push(...lines)
      if (this.#log.length > KEPT_LINES) this.#log.splice(0, this.#log.length - KEPT_LINES)
    })
  }
}
