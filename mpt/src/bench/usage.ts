import { readdirSync, readFileSync } from "node:fs"

export interface Usage {
  /** Of the whole process tree since it started, children that ended included. */
  cpuMs: number
  memoryMb: number
}

const TICK_MS = 10
const PAGE_BYTES = 4096

/** What the program behind a supervising shell uses, with everything it started. The shells do not count. */
export const usageOf = (shell: number): Usage => treeUsage(shell, 2)

/** CPU time since the start of the machine: of every program but this one and what it started. */
export function othersCpuMs(): number {
  // user, nice, system, then idle and waiting for a disk, then interrupts and time taken by a host.
  const [user, nice, system, , , irq, softirq, steal] = readFileSync("/proc/stat", "utf8").split("\n")[0]!.split(/\s+/).slice(1).map(Number)
  const all = [user, nice, system, irq, softirq, steal].reduce<number>((sum, ticks) => sum + (ticks ?? 0), 0)
  return all * TICK_MS - treeUsage(process.pid, 0).cpuMs
}

function treeUsage(root: number, fromDepth: number): Usage {
  const processes = new Map<number, { parent: number; ticks: number; pages: number }>()
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8")
      // The name in parentheses may hold spaces.
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ").map(Number)
      const ticks = fields[11]! + fields[12]! + fields[13]! + fields[14]!
      processes.set(Number(entry), { parent: fields[1]!, ticks, pages: fields[21]! })
    } catch {
      // It ended in between.
    }
  }
  const depth = (pid: number): number => {
    for (let steps = 0, current = pid; steps < 50; steps++) {
      if (current === root) return steps
      const parent = processes.get(current)?.parent
      if (!parent) return -1
      current = parent
    }
    return -1
  }
  let [ticks, pages] = [0, 0]
  for (const [pid, process] of processes) {
    if (depth(pid) < fromDepth) continue
    ticks += process.ticks
    pages += process.pages
  }
  return { cpuMs: ticks * TICK_MS, memoryMb: (pages * PAGE_BYTES) / 1024 ** 2 }
}
