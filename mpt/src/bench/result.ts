import type { Sample } from "./live.ts"
import { type Comparison, FEWEST_ROUNDS, type Metric, middle } from "./stats.ts"

/** One run of `mpt bench`, in `.mpt/bench/<start>.json`, written after every round. */
export interface BenchFile {
  format: 1
  started: string
  /** Missing while the run goes on, or if it was stopped. */
  isEnded?: boolean
  mode: "quick" | "full"
  /** Wanted, and played so far. */
  rounds: number
  played: number
  warmUpSeconds: number
  seconds: number
  /** The smallest share that counts as a difference. */
  least: number
  /** Which scenes, as on the command line. */
  asked: { files: string[]; name?: string; names?: string[] }
  /** Of the servers and scenes. A run goes on only with the same ones. */
  fingerprint: string
  machine: { processor: string; cores: number; memoryGb: number }
  /** False if other programs used the machine in many rounds. Then the numbers only check the method: publish none. */
  calm: boolean
  /** Rounds of a calm run in which other programs were busy. They are not compared. */
  leftOut: number[]
  engines: { name: string; engine: string; version: string }[]
  /** From the first round on, in the order in which they ran. */
  sessions: Session[]
  /** Rounds that failed twice. */
  missed: { round: number; engine: string; reason: string }[]
  scenes: Scene[]
  /** Start and join of a server, compared with the first engine. */
  comparisons: MetricComparison[]
}

export interface Session {
  round: number
  engine: string
  /** Average number of programs that wanted to run, before the server started. */
  load: number
  startMs: number
  joinMs: number
  /** Why this round had to be played a second time. */
  accident?: string
}

export interface Scene {
  name: string
  players: number
  /** Whether the engine did the same as vanilla. Without it, its numbers do not count. */
  correct: Record<string, { same: boolean; reason?: string; atFullSize?: boolean }>
  /** `retaken` says how often the round was played again, because less or more happened in it than in the others. */
  samples: ({ round: number; engine: string; retaken: number } & Sample)[]
  comparisons: MetricComparison[]
}

export interface MetricComparison extends Comparison {
  metric: string
  engine: string
  base: string
}

export const SESSION_METRICS: (Metric & { key: "startMs" | "joinMs" })[] = [
  { key: "startMs", name: "start", unit: "ms", digits: 0, matters: 200 },
  { key: "joinMs", name: "join", unit: "ms", digits: 0, matters: 50 },
]

export const METRICS: (Metric & { key: keyof Sample })[] = [
  { key: "ticksPerSecond", name: "ticks per second", unit: "", digits: 1, matters: 0.5, moreIsBetter: true },
  { key: "lateMs", name: "late ticks", unit: "ms", digits: 1, matters: 5 },
  { key: "cpuMsPerTick", name: "CPU per tick", unit: "ms", digits: 2, matters: 0.2 },
  { key: "memoryMb", name: "memory", unit: "MB", digits: 0, matters: 20 },
  { key: "clickMs", name: "click to answer", unit: "ms", digits: 1, matters: 5 },
  { key: "slowClickMs", name: "slow click", unit: "ms", digits: 1, matters: 10 },
]

export const tooShort = (rounds: number): string => `${rounds} rounds are too few to say which server is better. That needs ${FEWEST_ROUNDS}.`

export function describe(file: BenchFile): string {
  const names = file.engines.map(({ name }) => name)
  const lines = [
    `${file.mode} bench of ${file.started}, ${file.warmUpSeconds} s to warm up and ${file.seconds} s to measure in each round`,
    ...file.engines.map(({ name, version }) => `  ${name}: ${version}`),
  ]
  if (file.rounds < FEWEST_ROUNDS) lines.push(tooShort(file.rounds))
  if (file.played < file.rounds) lines.push(`${file.played} of ${file.rounds} rounds were played`)
  if (!file.calm) {
    const others = file.scenes.flatMap(({ samples }) => samples.map(({ othersCores }) => othersCores))
    lines.push(
      `NOT A RESULT: other programs used ${Math.min(...others).toFixed(1)} to ${Math.max(...others).toFixed(1)} of the ${file.machine.cores} cores.`,
      "These numbers only check the method. Do not publish them and do not rank servers by them.",
    )
  }
  if (file.leftOut.length) lines.push(`not compared, because other programs were busy: rounds ${file.leftOut.map((round) => round + 1).join(", ")}`)
  for (const { engine, round, reason } of file.missed) lines.push(`${engine} missed round ${round + 1}: ${reason}`)
  for (const { engine, round, accident } of file.sessions) if (accident) lines.push(`round ${round + 1} of ${engine} was played again after: ${accident}`)
  const table = (metrics: readonly Metric[], valuesOf: (metric: Metric, engine: string) => number[], comparisons: MetricComparison[]) => {
    const rows = [["", ...names]]
    for (const metric of metrics) {
      rows.push([
        `${metric.name}${metric.unit && `, ${metric.unit}`}`,
        ...names.map((engine) => {
          const values = valuesOf(metric, engine)
          if (!values.length) return "-"
          const [low, high] = [Math.min(...values), Math.max(...values)].map((value) => value.toFixed(metric.digits))
          return `${middle(values).toFixed(metric.digits)} (${low} to ${high})`
        }),
      ])
    }
    const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)))
    lines.push(...rows.map((row) => `  ${row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ")}`.trimEnd()))
    for (const { metric, engine, base, verdict, ratio, from, to } of comparisons) {
      const range = `${percent(ratio)}, ${percent(from)} to ${percent(to)}`
      if (verdict === "no visible difference") continue
      lines.push(`  ${metric}: ${verdict === "better" ? engine : base} is better (${engine} ${range})`)
    }
    const equal = comparisons.filter(({ verdict }) => verdict === "no visible difference")
    for (const engine of new Set(equal.map((comparison) => comparison.engine))) {
      const own = equal.filter((comparison) => comparison.engine === engine)
      lines.push(`  no visible difference between ${own[0]!.base} and ${engine}: ${own.map(({ metric }) => metric).join(", ")}`)
    }
  }

  const isCompared = ({ round }: { round: number }) => !file.leftOut.includes(round)
  const tooFew = (comparisons: MetricComparison[], others: string[]) => {
    const missing = others.filter((name) => !comparisons.some(({ engine }) => engine === name))
    if (missing.length && file.rounds >= FEWEST_ROUNDS) lines.push(`  too few rounds to compare: ${missing.join(", ")}`)
  }

  lines.push("", "starting a server")
  table(SESSION_METRICS, (metric, engine) => file.sessions.filter((session) => session.engine === engine && isCompared(session)).map((session) => session[(metric as (typeof SESSION_METRICS)[number]).key]), file.comparisons)
  tooFew(file.comparisons, names.slice(1))
  for (const { name, players, correct, samples, comparisons } of file.scenes) {
    lines.push("", `${name}, ${players} players`)
    table(METRICS, (metric, engine) => samples.filter((sample) => sample.engine === engine && isCompared(sample)).map((sample) => sample[(metric as (typeof METRICS)[number]).key]), comparisons)
    if (correct[names[0]!]!.same) tooFew(comparisons, names.slice(1).filter((engine) => correct[engine]!.same))
    const retaken = samples.reduce((total, sample) => total + sample.retaken, 0)
    if (retaken) lines.push(`  played again because the scene did not run as usual: ${retaken} times`)
    for (const [engine, { same, reason }] of Object.entries(correct)) {
      if (same) continue
      const measured = samples.some((sample) => sample.engine === engine)
      lines.push(`  ${engine} ${measured ? "has numbers, but does not do this scene right, so they do not count" : "was not measured"}: ${reason}`)
    }
  }
  return lines.join("\n")
}

function percent(ratio: number): string {
  const change = (ratio - 1) * 100
  return `${change >= 0 ? "+" : ""}${change.toFixed(0)}%`
}
