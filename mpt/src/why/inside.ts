import { execFile } from "node:child_process"
import { relative } from "node:path"
import { promisify } from "node:util"
import type { Pos, RunFile } from "../protocol.ts"
import { add } from "../blocks.ts"
import type { Engine } from "../engines.ts"
import { messageOf } from "../failure.ts"
import { describeDifference, firstDifference } from "../judge.ts"
import { scriptOf } from "../live/script.ts"
import { Side } from "../live/side.ts"
import { shell } from "../printable.ts"

const QUESTION_TIMEOUT = 20_000

export interface Inside {
  recording?: string
  answers: { command: string; lines: string[] }[]
  /** Commands that go deeper. */
  more: string[]
  /** What to know before believing the answers. */
  notes: string[]
}

/** Plays a run again on a server of its own, keeps what the server recorded, and asks the server about it. */
export async function lookInside(engine: Engine, file: RunFile, place: { pos: Pos; tick: number }, path: string, project: string): Promise<Inside | undefined> {
  const { recording } = engine
  if (!recording) return undefined
  const inside: Inside = { answers: [], more: [], notes: [] }
  const side = new Side(engine, file.test, project)
  try {
    await side.play(scriptOf(file), { saved: false })
    await side.keepRecording(path)
  } catch (error) {
    inside.notes.push(`there is no recording: ${messageOf(error)}`)
    return inside
  } finally {
    await side.close()
  }
  inside.recording = path
  const difference = firstDifference({ ...file, checks: [] }, until(side.file, file.lastTick))
  if (difference) inside.notes.push(`a fresh server gives another result, so this one depends on the tests that ran before: ${describeDifference(difference)}`)

  const short = relative(engine.cwd, path)
  const named = short.startsWith("..") ? path : short
  const fill = (command: string[]) => command.flatMap((part) => filled(part, place, file.origin, named))
  for (const question of recording.questions) {
    const [program, ...args] = fill(question)
    try {
      const { stdout, stderr } = await promisify(execFile)(program!, args, { cwd: engine.cwd, timeout: QUESTION_TIMEOUT })
      inside.answers.push({ command: shell([program!, ...args]), lines: `${stderr}${stdout}`.split("\n").filter(Boolean) })
    } catch (error) {
      const { stderr } = error as { stderr?: string }
      inside.notes.push(`no answer from ${shell([program!, ...args])}: ${stderr?.trim() || messageOf(error)}`)
    }
  }
  inside.more = (recording.more ?? []).map((command) => shell(fill(command)))
  return inside
}

function filled(part: string, { pos, tick }: { pos: Pos; tick: number }, origin: Pos, recording: string): string[] {
  if (part === "{place}") return pos.map(String)
  if (part === "{origin}") return origin.map(String)
  if (part === "{world}") return add(pos, origin).map(String)
  return [part.replace("{tick}", String(tick)).replace("{recording}", recording)]
}

/** Played again, a wait may last longer than it did in the run. */
function until(file: RunFile, lastTick: number): RunFile {
  const observed = Object.entries(file.observed).map(([player, events]) => [player, events.filter(({ tick }) => tick <= lastTick)])
  return { ...file, checks: [], observed: Object.fromEntries(observed) }
}
