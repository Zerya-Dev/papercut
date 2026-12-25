import { type BenchFile, METRICS, type MetricComparison, SESSION_METRICS } from "./result.ts"
import { compare, FEWEST_ROUNDS, type Metric, middle } from "./stats.ts"

/** Servers may differ this much in what they send, because a window does not begin at the same tick. */
const SAME_CHANGES = 0.1
/** Other programs may use this share of the machine, or half a core. */
const QUIET_SHARE = 0.05
/** Of the rounds, for a run that counts. Its busy rounds are left out. */
const QUIET_ROUNDS = 0.75

export const isSameWork = (changes: number, usual: number): boolean => Math.abs(changes / usual - 1) <= SAME_CHANGES

/** Fills in what the rounds so far say. May run again on the same file, after more rounds. */
export function conclude(file: BenchFile): void {
  const names = file.engines.map(({ name }) => name)
  const [base, ...others] = names as [string, ...string[]]
  const most = Math.max(0.5, QUIET_SHARE * file.machine.cores)
  const busy = new Set<number>()
  for (const { samples } of file.scenes) for (const { round, othersCores } of samples) if (othersCores > most) busy.add(round)
  file.calm = busy.size <= file.played * (1 - QUIET_ROUNDS)
  file.leftOut = file.calm ? [...busy].sort((a, b) => a - b) : []

  /** Only rounds that both servers played can be compared. */
  const against = <T extends { round: number; engine: string }>(rows: T[], engine: string, metrics: (Metric & { key: keyof T })[]): MetricComparison[] => {
    const rounds = (name: string) => new Map(rows.filter((row) => row.engine === name && !file.leftOut.includes(row.round)).map((row) => [row.round, row]))
    const own = rounds(engine)
    const pairs = [...rounds(base)].flatMap(([round, row]) => (own.has(round) ? [[row, own.get(round)!] as const] : []))
    if (pairs.length < FEWEST_ROUNDS) return []
    return metrics.map((metric) => ({
      metric: metric.name,
      engine,
      base,
      ...compare(pairs.map(([row]) => row[metric.key] as number), pairs.map(([, row]) => row[metric.key] as number), metric, file.least),
    }))
  }

  file.comparisons = others.flatMap((engine) => against(file.sessions, engine, SESSION_METRICS))
  for (const scene of file.scenes) {
    for (const [name, { atFullSize }] of Object.entries(scene.correct)) if (atFullSize) scene.correct[name] = { same: true }
    const changes = (engine: string) => scene.samples.filter((sample) => sample.engine === engine).map(({ changesPerTick }) => changesPerTick)
    // Vanilla decides what is right at full size too, if it takes part.
    const reference = file.engines.find(({ engine }) => engine === "vanilla")?.name ?? base
    const usual = scene.correct[reference]!.same ? changes(reference) : []
    for (const name of names) {
      const own = changes(name)
      if (!scene.correct[name]!.same || !own.length || !usual.length || isSameWork(middle(own), middle(usual))) continue
      const reason = `at full size it changes ${middle(own).toFixed(1)} blocks per tick, ${reference} ${middle(usual).toFixed(1)}`
      scene.correct[name] = { same: false, reason, atFullSize: true }
    }
    scene.comparisons = scene.correct[base]!.same
      ? others.filter((engine) => scene.correct[engine]!.same).flatMap((engine) => against(scene.samples, engine, METRICS))
      : []
  }
}
