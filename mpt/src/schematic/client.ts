import { rmSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"
import type { RunFile } from "../protocol.ts"
import { formatPos } from "../blocks.ts"
import { Failure, messageOf } from "../failure.ts"
import { projectOf, slug, writeWhole } from "../files.ts"
import { saveTest } from "../live/save.ts"
import { testSource } from "../live/script.ts"
import { DEFAULT_TESTS } from "../paths.ts"
import { place } from "../reporter.ts"
import { roomFor } from "../room.ts"
import { DEFAULT_PLAYERS, emptyRunFile } from "../run.ts"
import { findCatalog } from "./catalog.ts"
import { type Control, controlsOf, isInReach, scriptWith, trialsOn } from "./controls.ts"
import { count, type Loaded, loadMachine, notesOn, readMachine, some, tally, unknownBlocks } from "./load.ts"
import { formatSize } from "./limits.ts"

const HELP = `mpt schematic: machines built in the game

  mpt schematic <file>                  Its size, blocks, levers, buttons and plates, and what a scene cannot have.
  mpt schematic <file> --test <name>    Also write <name>.test.ts, which loads it, works one control and waits.

  --title <text>    The name of the test (default: from the file name).
  --dir <folder>    Where the test goes (default: mpt/tests).

It reads Sponge .schem files of version 2 and 3, .litematic files and the .nbt files of structure blocks.
In a test: await scene.load("machines/door.schem", { at: "0 0 0" }), with the path from the test file.`

const MOST_TRIALS = 8
/** Looking for a free place takes a while, and a file may consist of nothing but levers. */
const MOST_LOOKED_AT = 200
const MOST_LINES = 50

export async function schematic(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      test: { type: "string" },
      title: { type: "string" },
      dir: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  })
  const [file, ...more] = positionals
  if (values.help || !file || more.length) {
    console.log(HELP)
    return values.help ? 0 : 2
  }
  const path = resolve(file)
  const machine = readMachine(path)
  const catalog = findCatalog()
  const unknown = catalog ? unknownBlocks(machine.blocks, catalog) : []
  const names = tally(machine.blocks.map(({ state }) => state.replace(/\[.*/, "")))
  console.log([`${machine.format}, ${formatSize(machine.size)}, ${count(machine.blocks.length, "block")}`, ...atMost(names.map((name) => `  ${name}`))].join("\n"))
  if (!catalog) console.log("block names were not checked against Minecraft, run: just setup")
  for (const line of atMost(unknown.map((block) => `Minecraft ${catalog!.minecraft} has no block ${block}`))) console.log(line)
  for (const note of notesOn(machine, [0, 0, 0], catalog)) console.log(`note: ${note}`)
  if (unknown.length) return 1

  const loaded = attempt(() => loadMachine(path, undefined, "large"))
  if (loaded instanceof Error) {
    console.log(loaded.message)
    return 1
  }
  if (roomFor(loaded.blocks.map(({ pos }) => pos))) console.log('too large for the usual room, so a test needs { room: "large" }')
  const controls = controlsOf(loaded.blocks)
  console.log(controls.length ? "to work with" : "no lever, button or plate")
  for (const line of atMost(controls.map((control) => `  ${describe(control)}${isInReach(control) ? "" : ", too far from where the player starts"}`))) console.log(line)
  if (values.test === undefined) return 0
  writeFirst(path, loaded, values.test.replace(/\.test\.ts$/, ""), values)
  return 0
}

function attempt<T>(work: () => T): T | Error {
  try {
    return work()
  } catch (error) {
    return new Error(messageOf(error))
  }
}

const atMost = (lines: string[]): string[] => (lines.length > MOST_LINES ? [...lines.slice(0, MOST_LINES), `  and ${lines.length - MOST_LINES} more`] : lines)

const describe = ({ name, pos }: Control): string => `${name} at ${formatPos(pos)}`

function writeFirst(path: string, { blocks }: Loaded, target: string, { dir, title }: { dir?: string; title?: string }): void {
  const test = resolve(dir ?? DEFAULT_TESTS, `${target}.test.ts`)
  const controls = controlsOf(blocks)
  const room = roomFor(blocks.map(({ pos }) => pos))
  const trialOf = trialsOn(blocks)
  const control = controls.slice(0, MOST_LOOKED_AT).find(trialOf)
  if (controls.length && !control) throw new Failure("error", "no free place lets the player reach a control, write the test by hand")
  const name = title ?? basename(target).replaceAll(/[-_]+/g, " ")
  const saved = saveTest(test, name, { script: scriptWith(trialOf(control)!, { file: pathFrom(test, path) }, room) })
  console.log(control ? `${saved}, which works the ${describe(control)}` : `${saved}. Nothing in it starts the machine, so add what does`)
  if (relative(projectOf(dirname(test)), path).startsWith("..")) console.log(`${place(path)} is outside of the project, move it beside the test and change the path there`)
  console.log(`see what vanilla does: mpt record ${basename(test)} --draft${dir ? ` --dir ${dir}` : ""}`)
}

const pathFrom = (test: string, path: string): string => relative(dirname(test), path)

/** A scene file that tries every control, for `mpt explore`. */
export function writeTrials(path: string): string {
  const { blocks } = loadMachine(path, undefined, "large")
  const file = join(projectOf(process.cwd()), ".mpt/schematics", `${slug(basename(path))}.test.ts`)
  const controls = controlsOf(blocks)
  const room = roomFor(blocks.map(({ pos }) => pos))
  const load = { file: pathFrom(file, path) }
  const trialOf = trialsOn(blocks)
  const tests: string[] = []
  const blocked: string[] = []
  for (const control of controls.slice(0, MOST_LOOKED_AT)) {
    if (tests.length === MOST_TRIALS) break
    const steps = trialOf(control)
    if (steps) tests.push(testSource(describe(control), scriptWith(steps, load, room)))
    else blocked.push(describe(control))
  }
  if (blocked.length) console.log(`not tried, because no free place lets the player reach them: ${some(blocked)}`)
  if (controls.length > tests.length) console.log(`tries ${tests.length} of ${controls.length} controls, write a test for the others`)
  if (!tests.length) tests.push(testSource("nothing starts it", scriptWith(trialOf(undefined)!, load, room)))
  writeWhole(file, `import { test } from "mpt"\n\n${tests.join("\n")}`)
  return file
}

/** A folder with one run in which nothing happens, for the viewer. */
export function writePicture(path: string): { runs: string; run: string } {
  const { blocks, notes, machine } = loadMachine(path, undefined, "large")
  for (const note of notes) console.log(`note: ${note}`)
  const name = basename(path)
  const project = projectOf(process.cwd())
  const minecraft = findCatalog()?.minecraft ?? "unknown"
  const engine = { protocol: 0, engine: "schematic", engineVersion: machine.format, minecraft, capabilities: [], extensions: [] }
  const run: RunFile = {
    ...emptyRunFile({ file: name, name }, engine),
    scene: blocks,
    observed: { [DEFAULT_PLAYERS[0]!]: [] },
    lastTick: 1,
    ...(notes.length && { notes }),
  }
  const runs = join(project, ".mpt/schematics", slug(name))
  rmSync(runs, { recursive: true, force: true })
  writeWhole(join(runs, "schematic.json"), `${JSON.stringify(run)}\n`)
  return { runs, run: "schematic.json" }
}
