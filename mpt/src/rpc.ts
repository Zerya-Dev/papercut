import { createInterface } from "node:readline"
import type { Readable, Writable } from "node:stream"
import type { DriverErrorCode, DriverResponse } from "./protocol.ts"
import { Failure, messageOf } from "./failure.ts"

export class RpcError extends Error {
  readonly code: DriverErrorCode

  constructor(code: DriverErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

interface Pending {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
}

/** Requests and answers as JSON lines, for the driver and the test player alike. */
export class Rpc {
  readonly #name: string
  readonly #output: Writable
  readonly #pending = new Map<number, Pending>()
  #next = 1
  #broken: Error | undefined
  #gathers = false

  constructor(name: string, input: Readable, output: Writable) {
    this.#name = name
    this.#output = output
    output.on("error", (error) => this.fail(new Failure("error", `${name}: ${error.message}`)))
    input.on("error", (error) => this.fail(new Failure("error", `${name}: ${error.message}`)))
    // The interface repeats the errors of its input, and one that nobody listens to would end this process.
    createInterface({ input })
      .on("line", (line) => this.#receive(line))
      .on("error", () => {})
  }

  async request<T>(method: string, params: unknown): Promise<T> {
    if (this.#broken) throw this.#broken
    const id = this.#next++
    const answer = new Promise<unknown>((resolve, reject) => this.#pending.set(id, { resolve, reject }))
    this.#gather()
    this.#output.write(`${JSON.stringify({ id, method, params })}\n`)
    return (await answer) as T
  }

  /** Requests that nothing waited between leave in one write. */
  #gather(): void {
    if (this.#gathers) return
    this.#gathers = true
    this.#output.cork()
    process.nextTick(() => {
      this.#gathers = false
      this.#output.uncork()
    })
  }

  /** Rejects every open and later request. The first reason wins. */
  fail(error: Error): void {
    this.#broken ??= error
    for (const { reject } of this.#pending.values()) reject(this.#broken)
    this.#pending.clear()
  }

  #receive(line: string): void {
    let response: DriverResponse
    try {
      response = JSON.parse(line) as DriverResponse
    } catch (error) {
      this.fail(new Failure("error", `${this.#name} sent a line that is not JSON (${messageOf(error)}): ${line.slice(0, 80)}`))
      return
    }
    const pending = this.#pending.get(response.id)
    if (!pending) {
      this.fail(new Failure("error", `${this.#name} answered a request that was not open: ${line.slice(0, 80)}`))
      return
    }
    this.#pending.delete(response.id)
    if ("error" in response) pending.reject(new RpcError(response.error.code, response.error.message))
    else pending.resolve(response.result)
  }
}
