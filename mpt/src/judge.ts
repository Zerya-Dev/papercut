import type { Difference, Outcome, RunFile } from "./protocol.ts"
import type { Expected } from "./expected.ts"
import { compareSamples, firstDistributionDifference } from "./distribution.ts"
import { Failure, messageOf, OutOfSight, Stopped } from "./failure.ts"
import { changesIn, Digest, firstChangeDifference, firstCheckDifference, firstSceneDifference, inWords, resultOf } from "./result.ts"
import type { Trial } from "./run.ts"

export const show = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value))

export function describeDifference({ tick, where, expected, actual }: Difference): string {
  return `tick ${tick}, ${where}: expected ${show(expected)}, got ${show(actual)}`
}

/** Compares a run with the recorded result and writes the outcome into its file. */
export function judge({ file, stopped }: Trial, expected: Expected | undefined, howToRecord: string, isDraft = false): RunFile {
  const end = (outcome: Outcome, reason?: string) => Object.assign(file, reason === undefined ? { outcome } : { outcome, reason })
  const lost = stopped instanceof OutOfSight ? stopped : undefined
  if (stopped && !(stopped instanceof Stopped) && !(lost && expected)) {
    return end(stopped instanceof Failure ? stopped.outcome : "error", messageOf(stopped))
  }
  if (!expected) return end("error", `no expected result, ${howToRecord}`)
  if (expected.minecraft !== file.engine.minecraft) {
    return end("unsupported", `runs Minecraft ${file.engine.minecraft}, the expected result is from ${expected.minecraft}`)
  }

  const actual = resultOf(file)
  const wrongScene = firstSceneDifference(expected, actual)
  if (wrongScene) return end("setup-failed", `scene differs from the expected result: ${wrongScene}`)

  const checks = lost ? expected.checks.slice(0, file.checks.length) : expected.checks
  const distributions = expected.samples && !stopped ? compareSamples(expected.samples, actual.samples ?? []) : undefined
  const compared = expected.samples
    ? firstDistributionDifference(distributions ?? [], file.lastTick)
    : expected.checks.length
    ? firstCheckDifference(checks, file.checks, file.lastTick)
    : (firstChangeDifference(expected, actual) ??
      (file.checks.length ? firstCheckDifference([], file.checks, file.lastTick) : undefined))
  if (lost && !(compared && compared.tick <= lost.tick)) return end("error", lost.message)
  const first = stopped instanceof Stopped && (!compared || compared.tick >= stopped.difference.tick) ? stopped.difference : compared
  file.comparison = { equal: !first, expected: expected.changes }
  if (expected.checks.length) file.comparison.expectedChecks = expected.checks
  if (distributions) file.comparison.distributions = distributions
  if (isDraft) file.comparison.draft = true
  if (!first) return isDraft ? end("unconfirmed", `matches a draft from a single run, ${howToRecord}`) : end("pass")
  const reads = inWords(file.observed, first.actual)
  file.comparison.first = reads === undefined ? first : { ...first, reads }
  return end("fail", describeDifference(first))
}

/** Whether a server that does nothing after the scene was placed would also give this result. */
export function showsNothing(file: RunFile): boolean {
  if (file.checks.length) return endsWithEmptyDigest(file)
  return Object.values(file.observed).every((events) => changesIn(file.scene, events).length === 0)
}

const EMPTY_DIGEST = new Digest([]).of([])

/** Whether a digest without any change is the last one of its player. A check does not name the player, so the hash has to tell. */
function endsWithEmptyDigest({ scene, observed, checks }: RunFile): boolean {
  if (!checks.some(({ value }) => value === EMPTY_DIGEST)) return false
  const players = Object.values(observed).map((events) => {
    const digest = new Digest(scene)
    const digests = checks.map(({ tick }) => digest.of(events.filter((event) => event.tick <= tick)))
    return { digests, lastFull: checks.findLastIndex(({ value }, index) => value !== EMPTY_DIGEST && value === digests[index]) }
  })
  return checks.some(
    ({ value }, index) =>
      value === EMPTY_DIGEST && !players.some(({ digests, lastFull }) => digests[index] === EMPTY_DIGEST && lastFull > index),
  )
}

/** Compares two runs of the same test, `a` in the place of the expected one. */
export function firstDifference(a: RunFile, b: RunFile): Difference | undefined {
  const [left, right] = [resultOf(a), resultOf(b)]
  const scene = firstSceneDifference(left, right)
  const samples = compareSamples(left.samples ?? [], right.samples ?? [])
  const differences = [
    scene ? { tick: 1, where: "scene", expected: "the same scene", actual: scene } : undefined,
    firstDistributionDifference(samples, b.lastTick),
    firstChangeDifference(left, right),
    left.samples ? undefined : firstCheckDifference(left.checks, b.checks, b.lastTick),
  ]
  return differences.filter((difference) => difference !== undefined).sort((x, y) => x.tick - y.tick)[0]
}
