import type { Context } from "mpt"

/**
 * What the player reads after each command. Every command has a tick of its own. With `needed` the test is unsupported on a
 * server that lacks one of them.
 */
export async function answers({ player, step }: Context, commands: readonly string[], needed = false): Promise<string[]> {
  const read: string[] = []
  for (const command of commands) {
    const before = player.messageKeys().length
    await player.command(command, needed ? {} : { mayBeUnknown: true })
    await step()
    const keys = player.messageKeys().slice(before)
    const texts = player.messages().slice(before)
    read.push(`${command} -> ${keys.map((key, index) => shownData(key, texts[index]!)).join(" | ") || "nothing"}`)
  }
  return read
}

/** Data is compared with its fields in the order of the alphabet, because a server may print them in any order. */
function shownData(key: string, text: string): string {
  const data = /^commands\.data\.(block|entity|storage)\.query/.test(key) && /(?:data|contents): (.*)$/s.exec(text)?.[1]
  return data ? `data ${sorted(data)}` : key
}

const PIECE = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"{}[\],:]+|[{}[\],:]/g

export function sorted(data: string): string {
  const pieces = data.match(PIECE) ?? []
  let next = 0
  const value = (): string => {
    const piece = pieces[next++]!
    if (piece !== "{" && piece !== "[") return piece
    const end = piece === "{" ? "}" : "]"
    const entries: string[] = []
    while (pieces[next] !== end) {
      if (next >= pieces.length) throw new Error(`no end of ${piece} in ${data}`)
      if (pieces[next] === ",") next++
      else if (piece === "[") entries.push(value())
      else {
        const name = pieces[next]!.replace(/^"(.*)"$/, "$1")
        next += 2
        entries.push(`${name}: ${value()}`)
      }
    }
    next++
    return `${piece}${(piece === "{" ? entries.sort() : entries).join(", ")}${end}`
  }
  return value()
}
