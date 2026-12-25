import { Unprepared } from "../engines.ts"
import { messageOf } from "../failure.ts"
import { explain } from "../needs.ts"
import { type BenchRequest, continueBench, type OnPhase, runBench } from "./main.ts"
import type { WorkerMessage } from "./runner.ts"

// A process of its own, because a benchmark sets the environment for itself and must not share its processor time.
const request = JSON.parse(process.argv[2]!) as BenchRequest | "continue"
const say = (message: WorkerMessage) => console.log(JSON.stringify(message))
const onPhase: OnPhase = (name, left) => say({ kind: "phase", name, ...(left && { left }) })

try {
  await (request === "continue" ? continueBench(undefined, onPhase) : runBench(request, onPhase))
} catch (error) {
  say({ kind: "problem", message: error instanceof Unprepared ? explain(error.doing, error.output, "nothing was measured") : messageOf(error) })
  process.exitCode = 1
}
