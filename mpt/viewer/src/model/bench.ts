import { type BenchFile, type MetricComparison, METRICS, type Scene, SESSION_METRICS, tooShort } from "../../../src/bench/result.ts"
import { FEWEST_ROUNDS, type Metric, middle } from "../../../src/bench/stats.ts"
import { type Benches, type BenchEntry, type BenchJob, titleOf } from "../../shared/bench.ts"

/** What one server had in one round. */
export interface Reading {
  round: number
  value: number
  /** Other programs were busy, so it is not compared. */
  isLeftOut: boolean
}

export interface Cell {
  engine: string
  readings: Reading[]
  /** Of the rounds that count. */
  middle: number | undefined
}

export interface Verdict {
  /** This one against the first server. */
  engine: string
  kind: "better" | "worse" | "same" | "none"
  text: string
  /** By how much, with the range that is 99 percent sure. */
  change?: string
}

export interface Measure {
  name: string
  unit: string
  digits: number
  cells: Cell[]
  verdicts: Verdict[]
}

export interface Table {
  title: string
  players?: number
  /** Why some numbers do not count. */
  problems: string[]
  measures: Measure[]
}

export function tablesOf(file: BenchFile): Table[] {
  const scenes = file.scenes.map((scene): Table => ({
    title: titleOf(scene.name),
    players: scene.players,
    problems: failuresIn(scene),
    measures: METRICS.map((metric) => measure(file, metric, scene.samples, scene.comparisons, scene)),
  }))
  return [...scenes, { title: "starting the server", problems: [], measures: SESSION_METRICS.map((metric) => measure(file, metric, file.sessions, file.comparisons)) }]
}

function measure<T extends { round: number; engine: string }>(file: BenchFile, metric: Metric & { key: keyof T }, rows: readonly T[], comparisons: readonly MetricComparison[], scene?: Scene): Measure {
  const { name, unit, digits } = metric
  const cells = file.engines.map(({ name: engine }): Cell => {
    const readings = rows.filter((row) => row.engine === engine).map((row) => ({ round: row.round, value: row[metric.key] as number, isLeftOut: file.leftOut.includes(row.round) }))
    const counted = readings.filter(({ isLeftOut }) => !isLeftOut).map(({ value }) => value)
    return { engine, readings, middle: counted.length > 0 ? middle(counted) : undefined }
  })
  const [base, ...others] = cells as [Cell, ...Cell[]]
  const verdicts = others.map((cell): Verdict => {
    const { engine } = cell
    const failed = [base.engine, engine].filter((each) => scene?.correct[each]?.same === false)
    if (failed.length > 0) return { engine, kind: "none", text: `not compared, ${failed.join(" and ")} failed the scene` }
    if (file.rounds < FEWEST_ROUNDS) return { engine, kind: "none", text: "" }
    if (!file.calm) return { engine, kind: "none", text: "does not count, the machine was busy" }
    const comparison = comparisons.find((each) => each.metric === name && each.engine === engine)
    if (!comparison) return { engine, kind: "none", text: `too few rounds to compare, ${common(base, cell)} of ${FEWEST_ROUNDS}` }
    const change = `${engine} ${percent(comparison.ratio)}, surely between ${percent(comparison.from)} and ${percent(comparison.to)}`
    if (comparison.verdict === "no visible difference") return { engine, kind: "same", text: comparison.verdict, change }
    const isBetter = comparison.verdict === "better"
    return { engine, kind: isBetter ? "better" : "worse", text: `${isBetter ? engine : base.engine} is better`, change }
  })
  return { name, unit, digits, cells, verdicts }
}

const common = (a: Cell, b: Cell): number =>
  a.readings.filter(({ round, isLeftOut }) => !isLeftOut && b.readings.some((other) => other.round === round)).length

function failuresIn({ correct, samples }: Scene): string[] {
  return Object.entries(correct).flatMap(([engine, { same, reason = "" }]) => {
    if (same) return []
    const measured = samples.some((sample) => sample.engine === engine)
    return [`${engine} did not do the same as vanilla here${measured ? ", so its numbers do not count" : " and was not measured"}: ${reason}`]
  })
}

function percent(ratio: number): string {
  const change = Math.round((ratio - 1) * 100)
  return `${change > 0 ? "+" : change < 0 ? "−" : ""}${Math.abs(change)} %`
}

export interface Caveat {
  text: string
  /** The numbers do not count at all. */
  isProblem: boolean
}

/** What somebody has to know before they read the numbers. */
export function caveatsOf(file: BenchFile, isRunning: boolean): Caveat[] {
  const { calm, played, rounds, isEnded, leftOut, missed, mode, machine, scenes, least } = file
  const others = scenes.flatMap(({ samples }) => samples.map(({ othersCores }) => othersCores))
  const caveats: Caveat[] = []
  if (!calm && others.length > 0) {
    const used = `Other programs used ${Math.min(...others).toFixed(1)} to ${Math.max(...others).toFixed(1)} of the ${machine.cores} processor cores`
    caveats.push({ isProblem: true, text: `${isRunning ? "So far this run does not count" : "This run does not count"}. ${used} while it was measured.` })
  }
  if (rounds < FEWEST_ROUNDS) caveats.push({ isProblem: false, text: tooShort(rounds) })
  if (!isRunning && played < rounds) {
    caveats.push({
      isProblem: played < FEWEST_ROUNDS && rounds >= FEWEST_ROUNDS,
      text: `${isEnded ? `It ended after ${played} of ${rounds} rounds, because too few servers were left to compare` : `It was stopped after ${played} of ${rounds} rounds`}.${played < FEWEST_ROUNDS && rounds >= FEWEST_ROUNDS ? ` Servers can be compared after ${FEWEST_ROUNDS}.` : ""}`,
    })
  }
  if (leftOut.length > 0) caveats.push({ isProblem: false, text: `Other programs were busy in ${leftOut.length === 1 ? "round" : "rounds"} ${leftOut.map((round) => round + 1).join(", ")}, so ${leftOut.length === 1 ? "it is" : "they are"} not compared. Those points are hollow.` })
  for (const { engine, round, reason } of missed) caveats.push({ isProblem: false, text: `${engine} missed round ${round + 1}: ${reason}` })
  if (mode === "quick") caveats.push({ isProblem: false, text: `${rounds < FEWEST_ROUNDS ? "" : `A quick run sees only differences above ${least * 100} %. `}Servers in Java, such as vanilla, get faster in their first minutes, which it does not wait for.` })
  return caveats
}

/** The run that is open: the chosen one, or else the newest, which is the one that goes on right now. */
export function benchToShow(benches: Benches | undefined, id: string | undefined): BenchEntry | undefined {
  return benches?.runs.find((run) => run.id === id) ?? (id === undefined ? benches?.runs[0] : undefined)
}

/** Whether this file is the one that is being written, by the job of the page or by a benchmark in a terminal. */
export function isGoingOn(run: BenchEntry | undefined, job: BenchJob | null, benches: Benches | undefined): boolean {
  if (!run || run.isEnded) return false
  if (job?.status !== "running") return benches?.isMachineTaken === true && (run.isNext || (run === benches.runs[0] && run.played === 0))
  return job.wish === "continue" ? run.isNext : run === benches?.runs[0] && Date.parse(run.started) >= job.began
}
