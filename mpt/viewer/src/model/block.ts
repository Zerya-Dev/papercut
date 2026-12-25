import type { BlockState } from "../../../src/protocol.ts"

export interface Block {
  name: string
  props: Record<string, string>
}

const parsed = new Map<BlockState, Block>()

/** The result is shared, so it must not be changed. */
export function parseBlock(state: BlockState): Block {
  let block = parsed.get(state)
  if (!block) {
    const [, name = state, list = ""] = /^(?:minecraft:)?([^[]+)(?:\[(.*)\])?$/.exec(state) ?? []
    block = { name, props: Object.fromEntries(list.split(",").filter(Boolean).map((pair) => pair.split("=") as [string, string])) }
    parsed.set(state, block)
  }
  return block
}

export const blockName = (state: BlockState): string => parseBlock(state).name

/** What a person needs to read: `powered false → true`, or both names when the block itself changed. */
export function describeChange(before: BlockState, after: BlockState): string {
  const from = parseBlock(before)
  const to = parseBlock(after)
  if (from.name !== to.name) return `${from.name} → ${after}`
  const changed = Object.keys({ ...from.props, ...to.props }).filter((key) => from.props[key] !== to.props[key])
  if (changed.length === 0) return "sent again, unchanged"
  return changed.map((key) => `${key} ${from.props[key] ?? "none"} → ${to.props[key] ?? "none"}`).join(", ")
}

const STATES = /([\w:]+)\[([^\]]*)\]/g

/**
 * Both sides of a difference without the properties they share. The sides are block states or sentences with some, such as
 * `no change, still lever[face=floor,powered=true]`.
 */
export function contrast(expected: string, actual: string): { expected: string; actual: string } {
  const states = [...`${expected} ${actual}`.matchAll(STATES)].map(([state]) => parseBlock(state))
  const [first, ...others] = states
  if (!first || others.length === 0 || others.some(({ name }) => name !== first.name)) return { expected, actual }
  const differing = Object.keys(first.props).filter((key) => others.some(({ props }) => props[key] !== first.props[key]))
  if (differing.length === 0) return { expected, actual }
  let named = false
  const shorten = (text: string) => text.replaceAll(STATES, (state) => {
    const name = named ? "" : `${first.name} `
    named = true
    return name + differing.map((key) => `${key}=${parseBlock(state).props[key] ?? "none"}`).join(", ")
  })
  return { expected: shorten(expected), actual: shorten(actual) }
}
