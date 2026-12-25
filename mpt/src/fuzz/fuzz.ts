import { rmSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import type { Difference, RunFile } from "../protocol.ts"
import { type Engine, findEngine, prepare } from "../engines.ts"
import { Failure } from "../failure.ts"
import { projectOf } from "../files.ts"
import { firstDifference, show } from "../judge.ts"
import { DEFAULT_TESTS } from "../paths.ts"
import { DEFAULT_PLAYERS } from "../run.ts"
import { saveTest } from "../live/save.ts"
import { emptyScript, type Script, testSource } from "../live/script.ts"
import { Side } from "../live/side.ts"
import { type Part, PARTS } from "./blocks.ts"
import { generate, type Shape } from "./generate.ts"
import { Known } from "./known.ts"
import { shrink } from "./shrink.ts"

const HELP = `mpt fuzz: random scenes on two engines, until they differ

  mpt fuzz [-e engine] [-e engine]     Default: vanilla and papercut. The first one is right.

  --seed <n>            The first scene, the next one is n + 1. Default: random, and always printed.
  --count <n>           How many scenes. Default: no limit.
  --time <seconds>      How long to look. Default: 60, or no limit with --count.
  --bugs <n>            Stop after so many different findings. Default: 1.
  --all                 Do not stop there: play every scene, and only count the ones that differ after that.
  --blocks <a,b,c>      What to build with, for example repeater,lever,stone. Default: everything below that both
                        engines know. Another block can be named too, with its state: "oak_slab[type=top]".
  --without <a,b,c>     Leave these out.
  --size <x,y,z>        Default: 4,3,4. The player reaches about 4 blocks.
  --actions <n>         Default: 8.
  --pairs <n>           How many pairs of servers search at the same time. Default: 2.
  --known <file>        Keep what the first engine did in this file. The next search with the same options plays only
                        the second engine and is much faster. Delete the file after a change of the first engine or
                        its driver. A difference is always checked with the first engine itself.
  --save <file>         Add findings to <file>.test.ts among the tests. Default: .mpt/fuzz/<seed>.test.ts.

A finding is made as small as possible, checked again, printed and saved as a test. The exit code is 1 if there is one.

Blocks: ${PARTS.map(({ name }) => name).join(", ")}`

const PROGRESS_INTERVAL = 5_000
const CHECKS = 2
const MOST_SEEDS = 20

interface Finding {
  difference: Difference
  /** The run of the engine that is right. */
  right: RunFile
}

export async function fuzz(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      engine: { type: "string", short: "e", multiple: true },
      seed: { type: "string" },
      count: { type: "string" },
      time: { type: "string" },
      bugs: { type: "string", default: "1" },
      all: { type: "boolean" },
      blocks: { type: "string" },
      without: { type: "string" },
      size: { type: "string", default: "4,3,4" },
      actions: { type: "string", default: "8" },
      pairs: { type: "string", default: "2" },
      known: { type: "string" },
      save: { type: "string" },
      dir: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  })
  if (values.help) {
    console.log(HELP)
    return 0
  }
  const engines = values.engine ?? ["vanilla", "papercut"]
  if (engines.length !== 2 || engines[0] === engines[1]) throw new Failure("error", "fuzz compares two engines: -e vanilla -e papercut")
  const size = values.size.split(",").map((text) => whole(text, "--size"))
  if (size.length !== 3) throw new Failure("error", `--size ${values.size}: write x,y,z`)
  const shape: Shape = { size: size as [number, number, number], actions: whole(values.actions, "--actions") }
  const first = values.seed === undefined ? Math.floor(Math.random() * 1_000_000_000) : whole(values.seed, "--seed", 0)
  const count = values.count === undefined ? Infinity : whole(values.count, "--count")
  const time = values.time === undefined ? (values.count === undefined ? 60 : Infinity) : whole(values.time, "--time")
  const parts = partsFor(values.blocks, values.without)
  const repeat = ["blocks", "without", "size", "actions"] as const
  const options = [
    ...engines.map((engine) => `-e ${engine}`),
    ...repeat.flatMap((name) => (args.some((arg) => arg.startsWith(`--${name}`)) ? [`--${name} "${values[name]}"`] : [])),
  ].join(" ")

  const project = projectOf(process.cwd())
  const [right, tested] = engines.map(findEngine)
  for (const engine of [right!, tested!]) await prepare(engine)
  const limit = whole(values.bugs, "--bugs")
  const known = values.known === undefined ? undefined : new Known(resolve(values.known), right!.name)
  if (known) console.log(`${known.size} runs of ${right!.name} are known`)
  const pairs = Array.from({ length: Math.min(whole(values.pairs, "--pairs"), count) }, () => new Pair(right!, tested!, project, known))

  try {
    const usable = await pairs[0]!.usable(parts)
    const missing = parts.filter(({ name }) => !usable.has(name)).map(({ name }) => name)
    if (missing.length === parts.length) throw new Failure("error", "none of these blocks exists on both engines")
    console.log(`first seed ${first}, ${usable.size} kinds of blocks${missing.length ? `, left out because one engine lacks them: ${missing.join(", ")}` : ""}`)

    const found: string[] = []
    const started = Date.now()
    const seconds = () => (Date.now() - started) / 1000
    let [scenes, unstable, lastProgress] = [0, 0, started]
    const rate = () => `${scenes} scenes, ${(scenes / seconds()).toFixed(1)} per second`
    const isOver = () => scenes >= count || seconds() > time || (!values.all && found.length >= limit)
    const differing: number[] = []
    const skipped = new Map<string, number>()

    const search = async (pair: Pair) => {
      while (!isOver()) {
        const seed = first + scenes++
        if (Date.now() - lastProgress > PROGRESS_INTERVAL) {
          lastProgress = Date.now()
          console.error(`${rate()}, at seed ${seed}`)
        }
        const script = generate(seed, parts, usable, shape)
        if (!(await pair.compare(script, { known: true }))) {
          if (pair.trouble) skipped.set(pair.trouble, (skipped.get(pair.trouble) ?? 0) + 1)
          continue
        }
        if (!(await pair.isSure(script))) {
          unstable++
          console.log(`seed ${seed}: ${right!.name} is not the same every time, or the difference is not, left out`)
          continue
        }
        differing.push(seed)
        if (found.length >= limit) continue
        const small = await shrink(script, async (candidate) => (await pair.compare(candidate)) !== undefined)
        const finding = (await pair.isSure(small.script)) ? small.script : script
        const source = testSource("finding", finding)
        if (found.includes(source) || found.length >= limit) continue
        found.push(source)
        const difference = await pair.compare(finding, { test: { file: `${project}/fuzz/${seed}`, name: `fuzz ${seed}` } })
        if (!difference) throw new Failure("flaky", `seed ${seed} differs only sometimes`)
        report(seed, script, finding, small.tries, difference)
      }
    }
    await Promise.all(pairs.map(search))
    console.log(`${rate()}, ${found.length} ${found.length === 1 ? "finding" : "findings"}${unstable ? `, ${unstable} left out` : ""}`)
    for (const [trouble, times] of skipped) console.log(`${times} not compared: ${trouble}`)
    if (values.all && differing.length) {
      const seeds = differing.toSorted((a, b) => a - b)
      const more = seeds.length > MOST_SEEDS ? ` and ${seeds.length - MOST_SEEDS} more` : ""
      console.log(`${seeds.length} of ${scenes} scenes differ, seeds ${seeds.slice(0, MOST_SEEDS).join(", ")}${more}`)
    }
    return found.length ? 1 : 0
  } finally {
    await Promise.all(pairs.map((pair) => pair.close()))
  }

  function report(seed: number, script: Script, finding: Script, tries: number, { difference, right: run }: Finding): void {
    const blocks = ({ scene }: Script) => Object.keys(scene).length
    const path = values.save ? resolve(values.dir ?? DEFAULT_TESTS, `${values.save}.test.ts`) : join(project, `.mpt/fuzz/${seed}.test.ts`)
    const name = `fuzz ${seed}`
    // Only our own file from an earlier run can be there.
    if (!values.save) rmSync(path, { force: true })
    console.log(`
seed ${seed}: ${tested!.name} differs from ${right!.name} at tick ${difference.tick}, ${difference.where}
  ${right!.name}: ${show(difference.expected)}
  ${tested!.name}: ${show(difference.actual)}
made smaller in ${tries} tries: ${blocks(script)} to ${blocks(finding)} blocks, ${script.steps.length} to ${finding.steps.length} operations

${testSource(name, finding)}
${saveTest(path, name, { script: finding, ...(right!.reference && { run }) })}
again: mpt fuzz ${options} --seed ${seed} --count 1
check a fix: mpt test ${basename(path)} -e ${tested!.name}${values.save ? (values.dir ? ` --dir ${values.dir}` : "") : " --dir .mpt/fuzz"}
`)
  }
}

/** Two engines that play the same scripts at the same time. */
class Pair {
  readonly #right: Side
  readonly #tested: Side
  readonly #known: Known | undefined
  /** Why the last script could not be played on one of them. */
  trouble: string | undefined

  constructor(right: Engine, tested: Engine, project: string, known: Known | undefined) {
    const test = { file: `${project}/fuzz`, name: "fuzz" }
    this.#right = new Side(right, test, project)
    this.#tested = new Side(tested, test, project)
    this.#known = known
  }

  /** With a test, the runs are saved under its name. `known` allows an old run of the engine that is right. */
  async compare(script: Script, { test, known = false }: { test?: RunFile["test"]; known?: boolean } = {}): Promise<Finding | undefined> {
    const options = { saved: test !== undefined, ...(test && { test }) }
    const [right] = await Promise.all([this.#playRight(script, options, known), this.#tested.play(script, options)])
    const { trouble, file } = this.#tested
    // A scene that the right engine cannot play says nothing about the other one.
    this.trouble = !right ? `${this.#right.engine.name}: ${this.#right.trouble}` : trouble && `${this.#tested.engine.name}: ${trouble}`
    if (!right) return undefined
    const difference = firstDifference(right, file)
    if (difference && !(trouble && difference.tick > file.lastTick)) return { difference, right }
    if (!trouble || file.outcome === "unsupported") return undefined
    return { difference: { tick: file.lastTick + 1, where: "server", expected: "goes on", actual: trouble }, right }
  }

  async #playRight(script: Script, options: { saved: boolean; test?: RunFile["test"] }, known: boolean): Promise<RunFile | undefined> {
    const before = known ? this.#known?.get(script) : undefined
    if (before) return before
    await this.#right.play(script, options)
    if (this.#right.trouble) return undefined
    if (known) this.#known?.add(script, this.#right.file)
    return this.#right.file
  }

  /** Plays it again: the right engine has to do the same every time, and the difference has to stay. */
  async isSure(script: Script): Promise<boolean> {
    let before: RunFile | undefined
    for (let check = 0; check < CHECKS; check++) {
      const again = await this.compare(script)
      if (!again || (before && firstDifference(before, again.right))) return false
      before = again.right
    }
    return true
  }

  /** The parts that both engines place. */
  async usable(parts: readonly Part[]): Promise<Set<string>> {
    const usable = new Set<string>()
    for (const part of parts) {
      const script = { ...emptyScript(DEFAULT_PLAYERS), scene: { "0 0 0": part.state?.((list) => list[0]!) ?? part.name } }
      const [right] = await Promise.all([this.#playRight(script, { saved: false }, true), this.#tested.play(script, { saved: false })])
      for (const side of right ? [this.#tested] : [this.#right, this.#tested]) {
        if (side.file.engine.engineVersion === "unknown") throw new Failure("error", side.trouble!)
      }
      if (right && !this.#tested.trouble) usable.add(part.name)
    }
    return usable
  }

  async close(): Promise<void> {
    await Promise.all([this.#right.close(), this.#tested.close()])
  }
}

function partsFor(blocks: string | undefined, without: string | undefined): Part[] {
  // A comma inside brackets belongs to the state.
  const names = (text: string) => text.split(/,(?![^[]*\])/).map((name) => name.trim()).filter(Boolean)
  const left = new Set(without ? names(without) : [])
  const wanted = blocks ? names(blocks).map((name) => PARTS.find((part) => part.name === name) ?? { name, weight: 2 }) : PARTS
  return wanted.filter(({ name }) => !left.has(name))
}

function whole(text: string, option: string, minimum = 1): number {
  const value = Number(text)
  if (text.trim() === "" || !Number.isSafeInteger(value) || value < minimum) {
    throw new Failure("error", `${option} ${text}: not a whole number from ${minimum} up`)
  }
  return value
}
