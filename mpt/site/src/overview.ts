import { disagreements, h, OUTCOME_HELP, type SummaryRow, summaryTable } from "@mpt/viewer/embed"
import { type Change, changeOf, countResults, matcher, type Results, resultsOf, type Test } from "../shared/results.ts"
import { type Address, writeAddress } from "./address.ts"
import { dateOf, driverOf, versionOf } from "./words.ts"

/** What stands on the right while no test is open. */
export function overview(results: Results, address: Address, open: (id: string) => void): HTMLElement[] {
  const { servers } = results
  const tests = results.files.flatMap((file) => file.tests)
  const rows = servers.map((server, index): SummaryRow => ({
    name: server.name,
    notes: [versionOf(server), server.minecraft.join(", ") || "unknown", driverOf(server), dateOf(server.dates[1]).replace(" UTC", "")],
    counts: countResults(tests, index),
  }))
  const matches = matcher({ text: "", show: "disagree", server: undefined }, results)
  const different = results.files.flatMap((file) => file.tests.filter((test) => matches(test, file)))
  return [
    h("section", {}, h("div", { class: "scroll" }, summaryTable(rows, ["Version", "Minecraft", "Driven by", "Results from, UTC"]))),
    ...changes(results, tests, address),
    disagreements(different.map((test) => ({ key: test.id, name: test.name, states: resultsOf(test), why: whyOf(test, servers.map(({ name }) => name)) })), servers.map(({ name }) => name), open),
    h("section", { class: "about note" },
      h("h2", {}, "How to read this"),
      h("p", {}, "A test plays a small scene and compares what players see with a recording of Mojang's own server. There is no overall score, because many easy tests would hide a broken part of the game."),
      h("p", {}, `Unsupported: ${OUTCOME_HELP.unsupported} Not run: there is no result.`),
      servers.some(({ driver }) => driver === false) && h("p", {}, `Without a test driver, a server is asked through ordinary commands, which is less exact. A result counts there only if ${results.reference} passes the same test in the same way. A failure does not count when the player turned and clicked in the same tick, because there the direction can change from run to run. All of these are shown as unsupported.`)),
  ]
}

function whyOf({ problems = {} }: Test, names: readonly string[]): string {
  const known = names.filter((name) => problems[name])
  return known.map((name) => (known.length > 1 ? `${name}: ${problems[name]}` : problems[name])).join("\n")
}

function changes(results: Results, tests: readonly Test[], address: Address): HTMLElement[] {
  const { before, servers } = results
  if (!before) return []
  const amount = (index: number, change: Change) => tests.filter((test) => changeOf(test, index) === change).length
  const cell = (server: string, change: Change, number: number) => h("td", { class: `number ${number === 0 ? "none" : change === "broke" ? "fail" : "pass"}` },
    number === 0 ? "0" : h("a", { href: writeAddress({ ...address, text: "", show: change, server }) }, number.toLocaleString("en")))
  return [h("section", {}, h("h2", {}, "Since the earlier results"), h("div", { class: "scroll" }, h("table", { class: "summary" },
    h("thead", {}, h("tr", {}, ["Server", "Broke", "Fixed", "Earlier version", "Earlier results from"].map((name, index) => h("th", { scope: "col", class: index === 1 || index === 2 ? "number" : "" }, name)))),
    h("tbody", {}, servers.flatMap(({ name }, index) => {
      const earlier = before[index]
      return earlier ? [h("tr", {}, h("th", { scope: "row" }, name), cell(name, "broke", amount(index, "broke")), cell(name, "fixed", amount(index, "fixed")),
        h("td", { class: "fact" }, versionOf(earlier)), h("td", { class: "fact" }, dateOf(earlier.dates[1])))] : []
    })))))]
}
