import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { parseArgs } from "node:util"
import { startViewer } from "../server/start.ts"
import { fakePackets } from "./fake-packets.ts"
import { fakeRunner, save } from "./fake-runner.ts"
import { fixtureRuns } from "./runs.ts"

const { values } = parseArgs({
  options: { runs: { type: "string", default: ".mpt/demo" }, port: { type: "string" }, empty: { type: "boolean" }, "no-runner": { type: "boolean" }, packets: { type: "string", default: "0" } },
})

const runs = values.runs
await mkdir(runs, { recursive: true })
if (!values.empty) {
  for (const run of fixtureRuns) await save(runs, run)
  await writeFile(join(runs, "cut-off.json"), JSON.stringify(fixtureRuns[0]).slice(0, 700))
  await writeFile(join(runs, "newer-format.json"), JSON.stringify({ ...fixtureRuns[0], format: 2 }))
}
const viewer = await startViewer({
  runs,
  ...(!values["no-runner"] && { runner: fakeRunner(runs), packets: fakePackets({ padding: Number(values.packets) }) }),
  ...(values.port && { port: Number(values.port) }),
})
console.log(`Scene viewer with made-up runs: ${viewer.url}`)
