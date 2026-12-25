import type { RunFile } from "../protocol.ts"
import { findEngine, prepare } from "../engines.ts"
import { projectOf, readRun } from "../files.ts"
import { firstDifference, show } from "../judge.ts"
import { firstMessageDifference } from "../result.ts"
import { place } from "../reporter.ts"
import { scriptOf } from "./script.ts"
import { Side } from "./side.ts"

/** Plays a run file on engines and compares each with the run itself. Checks are code, so they are left out. */
export async function replay(path: string, engines: string[]): Promise<number> {
  const original: RunFile = { ...readRun(path), checks: [] }
  const source = original.engineName ?? original.engine.engine
  const project = projectOf(process.cwd())
  const test = { file: `${project}/replay/${original.test.file}`, name: original.test.name }
  let worked = true
  for (const name of new Set(engines)) {
    const engine = findEngine(name)
    await prepare(engine)
    const side = new Side(engine, test, project)
    await side.play(scriptOf(original)).finally(() => side.close())
    worked &&= !side.trouble
    const difference = firstDifference(original, side.file)
    if (difference) {
      console.log(`${name} differs from the run on ${source} at tick ${difference.tick}, ${difference.where}`)
      console.log(`  ${source}: ${show(difference.expected)}\n  ${name}: ${show(difference.actual)}`)
    } else if (!side.trouble) console.log(`${name} changed the same blocks as the run on ${source}`)
    const messages = firstMessageDifference(original, side.file)
    if (messages) {
      console.log(`${name} sent other messages than ${source}, first at tick ${messages.tick}, ${messages.where}`)
      console.log(`  ${source}: ${show(messages.expected)}\n  ${name}: ${show(messages.actual)}`)
    }
    if (side.trouble) console.log(`${name} stopped: ${side.trouble}`)
    console.log(`  run file ${place(side.report!.runFile)}`)
  }
  return worked ? 0 : 1
}
