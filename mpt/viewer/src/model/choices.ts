import type { TestRef } from "../../shared/runner.ts"
import { type Catalog, latestRun } from "./catalog.ts"
import { BROKEN } from "./list.ts"

/** One way to run tests again. Without `tests` it is about all of them, or about the open one. */
export interface Choice {
  name: string
  servers: string[]
  tests?: TestRef[]
}

/** On which of `servers` a test can run. With a single one there is nothing to choose. */
export function serverChoices(servers: readonly string[]): Choice[] {
  if (servers.length < 2) return []
  return [{ name: servers.length === 2 ? "On both" : "On all", servers: [...servers] }, ...servers.map((name) => ({ name: `Only on ${name}`, servers: [name] }))]
}

/** The same for all tests, and for each server those that went wrong there. */
export function listChoices(all: Catalog, servers: readonly string[]): Choice[] {
  const failed = servers.flatMap((server): Choice[] => {
    const tests = all.tests.filter((test) => test.listed && BROKEN.includes(latestRun(test, server)?.outcome ?? "not-run")).map(({ file, name }) => ({ file, name }))
    return tests.length > 0 ? [{ name: tests.length === 1 ? `The test that failed on ${server}` : `The ${tests.length} that failed on ${server}`, servers: [server], tests }] : []
  })
  const whole = serverChoices(servers)
  return [...(whole.length === 0 && failed.length > 0 ? [{ name: "All tests", servers: [...servers] }] : whole), ...failed]
}
