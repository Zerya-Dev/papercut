import { stripVTControlCharacters } from "node:util"

/** Control characters, separators of lines and marks that turn the direction of writing. */
const HIDDEN = /[\0-\x08\x0a-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g

/** A name on one line. A terminal must show what it holds and not obey it. */
export const printable = (name: string): string => name.replace(HIDDEN, escaped)

/** Text that may come from a server or a test: without colours, and line by line printable. */
export const printableLines = (text: string): string => stripVTControlCharacters(text).split(/\r?\n/).map(printable).join("\n")

/** A command to copy into a shell. */
export const shell = (command: string[]): string => command.map(quoted).join(" ")

function quoted(part: string): string {
  if (/^[\w./:=,@%+-]+$/.test(part)) return part
  if (part.search(HIDDEN) < 0) return `'${part.replaceAll("'", `'\\''`)}'`
  return `$'${part.replace(/[\\']/g, "\\$&").replace(HIDDEN, escaped)}'`
}

const escaped = (character: string): string => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`
