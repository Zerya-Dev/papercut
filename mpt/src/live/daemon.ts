import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server, type Socket } from "node:net"
import { dirname } from "node:path"
import { createInterface } from "node:readline"
import { findEngine, prepare } from "../engines.ts"
import { Failure, messageOf } from "../failure.ts"
import { type Request, Live } from "./live.ts"
import { ask, infoPath, socketPath } from "./place.ts"

export interface DaemonOptions {
  name: string
  project: string
  engines: string[]
  players: string[]
  /** Milliseconds without a command after which everything stops. */
  idle: number
}

export type Message = { op: "stop" } | Request

export interface Answer {
  ok: boolean
  text: string
}

/** Keeps the engines of one session running and answers commands until it is stopped or forgotten. */
export async function serve(options: DaemonOptions, ready: (text: string) => void): Promise<void> {
  const { name, project, idle } = options
  const info = infoPath(project, name)
  const { promise: ended, resolve: end } = Promise.withResolvers<void>()
  const live = new Live(name, options.engines.map(findEngine), options.players, project)
  let lastUse = Date.now()
  let busy = 0
  let queue: Promise<unknown> = Promise.resolve()

  const handle = async (socket: Socket, line: string) => {
    busy++
    const message = JSON.parse(line) as Message
    const answer = await (message.op === "stop" ? live.close().then(() => "stopped") : live.answer(message)).then(
      (text): Answer => ({ ok: true, text }),
      (error: unknown): Answer => ({ ok: false, text: messageOf(error) }),
    )
    if (message.op === "stop") {
      // The client waits for the end of the connection, which comes when this process is gone as well.
      socket.write(`${JSON.stringify(answer)}\n`, () => end())
      socket.unref()
    } else socket.end(`${JSON.stringify(answer)}\n`)
    lastUse = Date.now()
    busy--
  }

  const server = createServer((socket) => {
    socket.on("error", () => {})
    createInterface({ input: socket }).once("line", (line) => (queue = queue.then(() => handle(socket, line))))
  })
  mkdirSync(dirname(info), { recursive: true, mode: 0o700 })
  await listen(server, socketPath(project, name), name)
  writeFileSync(info, JSON.stringify({ name, engines: options.engines, pid: process.pid }))

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, end)
  const patrol = setInterval(() => {
    // Without its folder nobody can reach the session any more, for example because the worktree was removed.
    if ((!busy && Date.now() - lastUse > idle) || !existsSync(info)) end()
  }, Math.min(1_000, idle))

  try {
    const starting = (async () => {
      for (const engine of options.engines) await prepare(findEngine(engine))
      return live.start()
    })()
    queue = starting.catch(() => {})
    ready(await Promise.race([starting, ended.then(() => Promise.reject(new Failure("error", "stopped while starting")))]))
    lastUse = Date.now()
    await ended
  } finally {
    clearInterval(patrol)
    server.close()
    rmSync(info, { force: true })
    rmSync(socketPath(project, name), { force: true })
    await live.close()
  }
}

/** The socket is also the lock: only one process can listen on it. */
async function listen(server: Server, path: string, name: string): Promise<void> {
  const attempt = () =>
    new Promise<void>((resolve, reject) => {
      server.once("error", reject)
      server.listen(path, () => {
        server.off("error", reject)
        chmodSync(path, 0o600)
        resolve()
      })
    })
  try {
    await attempt()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error
    if (await ask(path).then(() => true, () => false)) throw new Failure("error", `session "${name}" is already running`)
    rmSync(path, { force: true })
    await attempt()
  }
}

if (import.meta.main) {
  const options = JSON.parse(process.argv[2]!) as DaemonOptions
  const tell = (answer: Answer) =>
    new Promise<void>((resolve) => (process.connected ? process.send!(answer, () => resolve()) : resolve())).then(() => process.disconnect?.())
  try {
    await serve(options, (text) => void tell({ ok: true, text }))
  } catch (error) {
    await tell({ ok: false, text: messageOf(error) })
    process.exitCode = 1
  }
  process.exit()
}
