import { basename, dirname } from "node:path"
import { parseArgs } from "node:util"
import { expectedPath, readExpected } from "../expected.ts"
import { writeWhole } from "../files.ts"
import { show } from "../judge.ts"
import { DEFAULT_TESTS } from "../paths.ts"
import type { Outcome } from "../protocol.ts"
import { TextReporter } from "../reporter.ts"
import { runTests } from "../start.ts"
import { fingerprint, readTrust, type Trust, trustPath } from "./trust.ts"

// Run as a program: plays tests on plain vanilla through commands and notes which ones give the recorded result.
// With names of test files only those are checked, and what is known about the others stays.
// A test with restarts or many repetitions takes long, so --runs asks for fewer, and the verdict says how many.
const ENGINE = "vanilla-commands"
const RUNS = 20
/** `error` is not one of them: then nobody knows what commands can do. */
const VERDICTS = new Set<Outcome>(["pass", "fail", "flaky", "unsupported", "setup-failed"])

process.env.MPT_CALIBRATE = "1"
const reporter = new TextReporter()
const { values, positionals: files } = parseArgs({ allowPositionals: true, options: { runs: { type: "string" } } })
const runs = Number(values.runs ?? RUNS)
await runTests({ mode: "test", engines: [ENGINE], runs, from: DEFAULT_TESTS, files }, reporter)

const trust: Trust = {
  about: 'Tests that do not need a driver, found by "just mpt-calibrate". Do not edit by hand.',
  minecraft: "",
  runs: RUNS,
  tests: files.length ? { ...readTrust(DEFAULT_TESTS)?.tests } : {},
}
for (const { file } of reporter.finished) delete trust.tests[basename(file)]
const unusable = [...reporter.problems]
for (const { file, name, report } of reporter.finished.toSorted((a, b) => a.file.localeCompare(b.file))) {
  const expected = readExpected(expectedPath(file)).get(name)
  if (!expected || !VERDICTS.has(report.outcome)) {
    unusable.push(`${name}: ${report.outcome}, ${report.reason}`)
    continue
  }
  if (dirname(file) !== DEFAULT_TESTS.replace(/\/$/, "")) throw new Error(`${file}: only tests directly in ${DEFAULT_TESTS} are supported`)
  trust.minecraft = expected.minecraft
  const tests = (trust.tests[basename(file)] ??= {})
  tests[name] = { expected: fingerprint(expected), ...(runs !== RUNS && { runs }), ...(report.outcome !== "pass" && { needsDriver: describe(report) }) }
}
if (unusable.length || !reporter.finished.length) {
  console.error(["nothing saved:", ...unusable].join("\n  "))
  process.exit(1)
}
trust.tests = Object.fromEntries(Object.entries(trust.tests).sort(([a], [b]) => a.localeCompare(b)))
writeWhole(trustPath(DEFAULT_TESTS), `${JSON.stringify(trust, undefined, 2)}\n`)
const verdicts = Object.values(trust.tests).flatMap((tests) => Object.values(tests))
// Vitest set it because tests failed, and here that is a result.
process.exitCode = 0
console.log(`${verdicts.filter(({ needsDriver }) => !needsDriver).length} of ${verdicts.length} tests work without a driver`)

/** How many runs differed is chance, so it is not written down. */
function describe({ outcome, difference, reason }: (typeof reporter.finished)[number]["report"]): string {
  if (outcome === "flaky") return "the result changes from run to run"
  return difference ? `then ${difference.where} is ${show(difference.actual)} in tick ${difference.tick}` : reason!
}
