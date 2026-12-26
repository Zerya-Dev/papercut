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
    read.push(`${command} -> ${keys.join(" | ") || "nothing"}`)
  }
  return read
}
