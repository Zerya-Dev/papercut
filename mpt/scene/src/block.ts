import type { BlockState } from "../../src/protocol.ts"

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
