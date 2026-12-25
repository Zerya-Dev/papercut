import { execFileSync } from "node:child_process"
import { expect, test } from "vitest"
import { printable, printableLines, shell } from "./printable.ts"

const NAME = "a \u001b[31mred\u001b]0;title\u0007 \"lamp\"\nit's \\ \u202eon\t\u009b2J"

test("shows control characters instead of obeying them", () => {
  expect(printable(NAME)).toBe('a \\u001b[31mred\\u001b]0;title\\u0007 "lamp"\\u000ait\'s \\ \\u202eon\t\\u009b2J')
  expect(printable("lampa świeci, 灯 👩‍🔧")).toBe("lampa świeci, 灯 👩‍🔧")
})

test("keeps the lines of a text and drops its colours", () => {
  expect(printableLines("\u001b[31mred\u001b[39m\r\nbell \u0007")).toBe("red\nbell \\u0007")
})

test("a command to copy gives the shell the same words", () => {
  const command = shell(["printf", "%s|", NAME, "it's plain", "simple"])
  expect(printable(command)).toBe(command)
  expect(execFileSync("bash", ["-c", command], { encoding: "utf8", env: { ...process.env, LC_ALL: "C.UTF-8" } })).toBe(`${NAME}|it's plain|simple|`)
})
