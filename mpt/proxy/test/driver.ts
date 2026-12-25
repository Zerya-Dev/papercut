#!/usr/bin/env node
// Records MPT's own driver and test player through `proxy wrap`: real markers, exact ticks.
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { findEngine } from "../../src/engines.ts"
import type { Pos } from "../../src/protocol.ts"
import { Session } from "../../src/session.ts"

const RUN = fileURLToPath(new URL("../../java/run", import.meta.url))
const LEVER: Pos = [2, 65, 0]
const SCENE: { pos: Pos; state: string }[] = [
  { pos: [2, 64, 0], state: "stone" },
  { pos: LEVER, state: "lever[face=floor]" },
  { pos: [3, 64, 0], state: "redstone_lamp" },
]

const work = mkdtempSync(join(tmpdir(), "mpt-proxy-"))
process.env.MPT_CAPTURES ??= join(work, "captures")
try {
  await record()
  check()
} finally {
  rmSync(work, { recursive: true, force: true })
}

function claim(what: string, holds: boolean): void {
  if (!holds) process.exitCode = 1
  console.log(`${holds ? "ok   " : "FAIL "} ${what}`)
}

function proxy(...args: string[]): string[] {
  return spawnSync(RUN, ["proxy", ...args], { encoding: "utf8" }).stdout.trimEnd().split("\n")
}

async function record(): Promise<void> {
  const vanilla = findEngine("vanilla")
  const session = await Session.start({ ...vanilla, server: [RUN, "proxy", "wrap", "driver", "--", RUN, "vanilla", "{workdir}"] })
  try {
    await session.join(["Alice"])
    for (const wait of [5, 5, 6]) await clickAfter(session, wait)
  } finally {
    // Kills the server, so the proxy has no time to finish the capture.
    await session.close()
  }
}

async function clickAfter(session: Session, wait: number): Promise<void> {
  await session.reset("0", "the proxy")
  await session.scene(SCENE)
  await session.step(wait)
  await session.act("Alice", { kind: "use", pos: LEVER, face: "up" })
  await session.step(5)
  await session.act("Alice", { kind: "use", pos: LEVER, face: "up" })
  await session.step(10)
}

function check(): void {
  const lamps = proxy("list", "driver", "--reset", "1", "--grep", "redstone_lamp[")
  console.log(lamps.join("\n"))
  const ticks = lamps.slice(1, 3).map((line) => line.trim().split(/\s+/)[2])
  claim("every packet of the driver is decoded", /^ +0 +0 +total$/.test(proxy("count", "driver", "--errors").slice(1).join("\n")))
  claim("the lamp is placed in tick 1 and lit in tick 6, right after the click", ticks.join() === "1,6")
  const same = proxy("compare", "driver@1", "driver@2", "--tick", "1..100")
  console.log(same.join("\n"))
  claim("the same test twice does not differ, ticks included", same[0]!.startsWith("no difference") && !same[0]!.includes("ticks not compared"))
  const late = proxy("compare", "driver@2", "driver@3", "--tick", "1..100", "--dir", "s>c")
  console.log(late.join("\n"))
  claim("a click one tick later is seen as a difference of one tick", late.some((line) => line.includes("moved 1 tick later in B: ")))
}
