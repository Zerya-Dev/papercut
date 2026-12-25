import { createHash } from "node:crypto"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Answer, Message } from "./daemon.ts"

// The kernel does not take longer socket paths, and worktrees can lie deep.
const LONGEST_SOCKET_PATH = 100

export const liveFolder = (project: string): string => join(project, ".mpt/live")
export const infoPath = (project: string, name: string): string => join(liveFolder(project), `${name}.json`)
export const logPath = (project: string, name: string): string => join(liveFolder(project), `${name}.log`)

export function socketPath(project: string, name: string): string {
  const path = join(liveFolder(project), `${name}.sock`)
  if (Buffer.byteLength(path) <= LONGEST_SOCKET_PATH) return path
  return join(tmpdir(), `mpt-live-${createHash("sha256").update(path).digest("hex").slice(0, 16)}.sock`)
}

/** Sends one message to a session. Without a message it only finds out whether somebody listens. */
export function ask(path: string, message?: Message): Promise<Answer | undefined> {
  return new Promise((resolve, reject) => {
    const socket = connect(path)
    let text = ""
    socket.once("error", reject)
    socket.once("connect", () => {
      if (message) socket.write(`${JSON.stringify(message)}\n`)
      else socket.destroy()
    })
    socket.setEncoding("utf8").on("data", (chunk: string) => (text += chunk))
    socket.once("close", () => {
      if (!message) resolve(undefined)
      else if (text) resolve(JSON.parse(text) as Answer)
      else reject(new Error("the session ended before it answered"))
    })
  })
}
