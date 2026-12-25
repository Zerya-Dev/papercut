/** Finds the first slot that holds enough of an item, or any amount of it. */
export function slotWith(slots: readonly [string, string][], item: string, count = 1): { slot: string; held: number } | undefined {
  for (const [slot, held] of slots) {
    const space = held.lastIndexOf(" ")
    const amount = Number(held.slice(space + 1))
    if (held.slice(0, space) === item && amount >= count) return { slot, held: amount }
  }
  return undefined
}

export function slotForPart(items: ReadonlyMap<number, string>): number {
  let slot = 0
  while (items.has(slot)) slot++
  return slot
}
