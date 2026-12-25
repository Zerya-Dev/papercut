import { hasResult, latestRun, type TestNode } from "./catalog.ts"

/** The server whose behaviour is right. */
export const REFERENCE = "vanilla"
/** What the reference did when the test was recorded. It stands in the `.expected` file beside the test. */
export const RECORDING = "vanilla (recorded)"

const USUAL = ["papercut", REFERENCE]

/** Those that most people want come first. */
export const inOrder = (engines: readonly string[]): string[] => [...USUAL.filter((name) => engines.includes(name)), ...engines.filter((name) => !USUAL.includes(name))]

/** The server that the page is about, and then those that a person compares it with. Any of them may be gone by now. */
export function serversOn(engines: readonly string[], main: string | undefined, others: readonly string[]): string[] {
  const first = main !== undefined && engines.includes(main) ? main : inOrder(engines)[0]
  return first === undefined ? [] : [first, ...others.filter((name) => name !== first && engines.includes(name))]
}

/** A benchmark always compares. The others are measured against the first one, so that is the reference when it takes part. */
export function serversToMeasure(engines: readonly string[], chosen: readonly string[] | undefined): string[] {
  const on = engines.filter((name) => (chosen ?? USUAL).includes(name))
  return [...on.filter((name) => name === REFERENCE), ...inOrder(on).filter((name) => name !== REFERENCE)]
}

/** Where to look for a run of a test: on the servers of the page, and then on the others. */
export function serversOf(test: TestNode, engines: readonly string[], on: readonly string[]): string[] {
  return [...on, ...engines.filter((engine) => !on.includes(engine) && latestRun(test, engine))]
}

/** What stands beside `left`: what a person chose, or the first other server that has run the test, or else the recording. */
export function rightOf(test: TestNode, servers: readonly string[], left: string, wanted: string | undefined, hasRecording: boolean): string | undefined {
  const order = [wanted, ...servers, RECORDING]
  return order.find((name): name is string => {
    if (name === undefined || name === left) return false
    if (name === RECORDING) return hasRecording
    const run = latestRun(test, name)
    return run !== undefined && hasResult(run)
  })
}
