import { spawn } from "node:child_process"
import { once } from "node:events"
import { Failure } from "../failure.ts"

export const MACHINE_LOCK = "/etc/machine-id"

/** The same lock as `just bench`: two benchmarks at once would measure each other. */
export async function lockMachine(onWait: () => void): Promise<() => void> {
  const holder = spawn("bash", ["-c", 'exec 9<"$1"; flock -n 9 || { echo waiting; flock 9; }; echo locked; read -r _', "lock", MACHINE_LOCK], {
    stdio: ["pipe", "pipe", "inherit"],
  })
  holder.stdout.setEncoding("utf8")
  for (let text = ""; !text.includes("locked"); ) {
    const [chunk] = (await Promise.race([once(holder.stdout, "data"), once(holder, "exit").then(() => [undefined])])) as [string | undefined]
    if (chunk === undefined) throw new Failure("error", "cannot lock this machine for the benchmark")
    if (chunk.includes("waiting")) {
      console.error("waiting for another benchmark on this machine to end")
      onWait()
    }
    text += chunk
  }
  return () => holder.stdin.end()
}
