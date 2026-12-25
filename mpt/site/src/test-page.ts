import { backButton, coloured, h, stateMark } from "@mpt/viewer/embed"
import { BROKEN, type Results, resultsOf, type Test, type TestDetail, type TestFile } from "../shared/results.ts"
import { type Address, writeAddress } from "./address.ts"
import { wordOf } from "./words.ts"

/** The server that a person most likely wants to see, and the reference next to it. */
export function chooseServers(results: Results, test: Test, { left, right, server }: Address): { left: string; right: string | undefined } {
  const states = resultsOf(test)
  const names = results.servers.map(({ name }) => name)
  const known = (name: string | undefined) => (name !== undefined && names.includes(name) ? name : undefined)
  const ran = names.filter((_, index) => states[index] !== "not-run")
  const first = known(left) ?? known(server)
    ?? names.find((_, index) => BROKEN.has(states[index]!))
    ?? ran.find((name) => name !== results.reference && states[names.indexOf(name)] === "pass")
    ?? ran[0] ?? names[0]!
  const others = [results.reference, ...ran, ...names].filter((name) => names.includes(name) && name !== first)
  const second = known(right)
  return { left: first, right: second !== undefined && second !== first ? second : others[0] }
}

export function testHeader(results: Results, test: Test, file: TestFile, address: Address, left: string, back: () => void): Node[] {
  const states = resultsOf(test)
  return [
    backButton(back),
    h("h2", { title: test.name }, test.name),
    h("p", { class: "place position one-line" }, file.path),
    h("nav", { class: "servers", "aria-label": "Servers" }, results.servers.map(({ name }, index) =>
      h("a", { href: writeAddress({ ...address, left: name, right: undefined, tick: undefined }), "data-key": `server ${name}`, title: `${name}: ${wordOf(states[index]!).toLowerCase()}`, ...(name === left && { "aria-current": "true" }) },
        stateMark(states[index]!), name))),
  ]
}

export function source(detail: TestDetail, text: string): Node[] {
  const lines = text.replace(/\n$/, "").split("\n")
  const start = (detail.line ?? 1) - 1
  const indent = (line: string) => line.length - line.trimStart().length
  const end = lines.findIndex((line, index) => index >= start && /^\s*\}\)/.test(line) && indent(line) <= indent(lines[start]!))
  return [h("pre", {}, lines.map((line, index) => h("div", { class: index >= start && index <= end ? "line mine" : "line" },
    h("span", { class: "number", "aria-hidden": "true" }, index + 1), h("code", {}, coloured(line)))))]
}
