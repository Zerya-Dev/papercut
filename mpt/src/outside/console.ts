import { createInterface } from "node:readline"
import type { Readable, Writable } from "node:stream"

interface Waiting {
  pattern: RegExp
  resolve: (match: RegExpExecArray) => void
  reject: (error: Error) => void
}

/** A program with open pipes. */
interface Program {
  stdin: Writable | null
  stdout: Readable | null
}

/** The console of a running server: commands go in, log lines come out. */
export class Console {
  readonly #server: Program
  /** Lines since the last `forget`, without colors. */
  lines: string[] = []
  #waiting: Waiting | undefined

  constructor(server: Program, copy: { write(text: string): unknown }, errors?: Readable) {
    this.#server = server
    server.stdin!.on("error", () => {})
    for (const stream of [server.stdout!, ...(errors ? [errors] : [])]) {
      createInterface({ input: stream }).on("line", (colored) => {
        const line = colored.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
        copy.write(`${line}\n`)
        this.lines.push(line)
        const match = this.#waiting?.pattern.exec(line)
        if (match) this.#take()!.resolve(match)
      })
    }
  }

  run(command: string): void {
    this.#server.stdin!.write(`${command}\n`)
  }

  /** The server is gone, so nobody will answer. */
  fail(error: Error): void {
    this.#take()?.reject(error)
  }

  forget(): void {
    this.lines = []
  }

  /** Runs a command and waits for the first later line that matches. */
  async ask(command: string, pattern: RegExp, timeout = 10_000): Promise<RegExpExecArray> {
    const answer = this.next(pattern, timeout, `an answer to "${command}"`)
    this.run(command)
    return answer
  }

  next(pattern: RegExp, timeout: number, what: string): Promise<RegExpExecArray> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.#take()?.reject(new TimeoutError(`no ${what} within ${timeout / 1000} s`)), timeout)
      this.#waiting = {
        pattern,
        resolve: (match) => (clearTimeout(timer), resolve(match)),
        reject: (error) => (clearTimeout(timer), reject(error)),
      }
    })
  }

  #take(): Waiting | undefined {
    const waiting = this.#waiting
    this.#waiting = undefined
    return waiting
  }
}

export class TimeoutError extends Error {}
