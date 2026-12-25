import { count, h, stateMark, together, type TreeRow } from "@mpt/viewer/embed"
import { shortName } from "../shared/names.ts"
import { type Filter, matcher, type Results, resultsOf, type Show, type TestFile } from "../shared/results.ts"
import { type Address, writeAddress } from "./address.ts"
import { driverOf, versionOf } from "./words.ts"

export function matching(results: Results, filter: Filter): TestFile[] {
  const matches = matcher(filter, results)
  return results.files.map((file) => ({ ...file, tests: file.tests.filter((test) => matches(test, file)) })).filter(({ tests }) => tests.length > 0)
}

export const CATEGORY = "category "
export const FILE = "file "

/** Categories, their files, and the tests. `closed` has the keys of rows that hide what is inside. */
export function treeRows(results: Results, files: readonly TestFile[], closed: ReadonlySet<string>): TreeRow[] {
  const group = (key: string, level: number, name: string, inside: readonly TestFile[]): TreeRow => {
    const states = inside.flatMap(({ tests }) => tests.map(resultsOf))
    return {
      key,
      level,
      name,
      state: together(states.flat()),
      states: results.servers.map((_, index) => together(states.map((each) => each[index]!))),
      expanded: !closed.has(key),
      title: `${name}, ${count(states.length, "test")}`,
    }
  }
  return [...Map.groupBy(files, ({ category }) => category)].flatMap(([category, inside]) => {
    const top = group(CATEGORY + category, 0, category, inside)
    if (!top.expanded) return [top]
    return [top, ...inside.flatMap((file) => {
      const row = group(FILE + file.path, 1, shortName(file.path), [file])
      if (!row.expanded) return [row]
      return [row, ...file.tests.map((test): TreeRow => {
        const states = resultsOf(test)
        return { key: test.id, level: 2, name: test.name, state: together(states), states }
      })]
    })]
  })
}

/** Small filters with the number of tests behind each. */
export function filters(results: Results, address: Address): HTMLElement[] {
  const all = results.files.flatMap((file) => file.tests.map((test) => ({ file, test })))
  const here = address.server
  const filter = (show: Show, title: string, content: (Node | string | false)[]) => {
    const matches = matcher({ ...address, show }, results)
    const amount = all.filter(({ file, test }) => matches(test, file)).length
    return h("a", { class: "filter", href: writeAddress({ ...address, show }), title, "aria-label": `${title}: ${amount.toLocaleString("en")}`, "data-key": `show ${show}`, ...(show === address.show && { "aria-current": "true" }) }, content, h("b", {}, amount.toLocaleString("en")))
  }
  return [
    filter("all", "All tests", ["All"]),
    filter("broken", `Fails on ${here ?? "any server"}`, [stateMark("fail", "Fails")]),
    filter("unsupported", `Unsupported on ${here ?? "any server"}`, [stateMark("unsupported")]),
    filter("not-run", `Not run on ${here ?? "any server"}`, [stateMark("not-run")]),
    filter("broken-here", `Fails on ${here ?? "a server"}, but passes on ${results.reference}`, [`Not as ${results.reference}`]),
    filter("disagree", here ? `${here} and another server have different verdicts` : "Passes on one server and fails on another", ["Disagree"]),
    ...(results.before ? [filter("broke", "Passed in the earlier results, and does not now", ["Broke"]), filter("fixed", "Passes now, and did not in the earlier results", ["Fixed"])] : []),
  ]
}

export function serverChoice(results: Results, address: Address): HTMLElement {
  return h("select", { "data-key": "on", name: "on", "aria-label": "Results of" },
    h("option", { value: "", selected: !address.server }, "Any server"),
    results.servers.map((server) => h("option", { value: server.name, selected: server.name === address.server, title: `${versionOf(server)}, ${driverOf(server)}` }, server.name)))
}
