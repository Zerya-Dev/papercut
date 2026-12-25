import type { Face } from "../protocol.ts"
import { parsePos } from "../blocks.ts"
import { DEFAULT_PLAYERS } from "../run.ts"
import type { Blocks, Script, Step } from "../live/script.ts"
import { FACES, isClickable, isDoor, nameOf, type Part, type Pick, standing } from "./blocks.ts"

export interface Shape {
  size: readonly [x: number, y: number, z: number]
  actions: number
}

/** The same numbers for the same seed, everywhere. */
export function randomFrom(seed: number): () => number {
  let state = Math.imul(seed ^ 0x5bd1e995, 0x9e3779b1) | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
}

const TICKS = [1, 1, 2, 3, 5, 9]
const LAST_TICKS = 12
const EMPTY = 0.2

/**
 * A random scene and what a player does in it. A part that is not `usable` still takes its turn and leaves a gap, so
 * that a seed means the same scene after an engine has learned another block.
 */
export function generate(seed: number, parts: readonly Part[], usable: ReadonlySet<string>, { size, actions }: Shape): Script {
  const random = randomFrom(seed)
  const pick: Pick = (list) => list[Math.floor(random() * list.length)]!
  const weighted = parts.flatMap((part) => Array<Part>(part.weight).fill(part))
  const cubes = weighted.filter((part) => !part.state && !part.item && part.name !== "redstone_torch")
  const stateOf = (part: Part) => part.state?.(pick) ?? part.name

  const blocks: Blocks = {}
  const [width, height, depth] = size
  for (let x = 0; x < width; x++) {
    for (let z = 0; z < depth; z++) {
      for (let y = 0; y < height; y++) {
        const part = pick(y === 0 && cubes.length ? cubes : weighted)
        const state = stateOf(part)
        const isEmpty = y > 0 && random() < EMPTY
        const position = `${x} ${y} ${z}`
        if (isEmpty || blocks[position] || !usable.has(part.name)) continue
        if (isDoor(state)) {
          if (y + 1 >= height) continue
          blocks[`${x} ${y + 1} ${z}`] = state.replace("half=lower", "half=upper")
        }
        blocks[position] = state
      }
    }
  }
  const scene = standing(blocks)

  const steps: Step[] = []
  const act = (action: Extract<Step, { kind: "act" }>["action"]) => steps.push({ kind: "act", player: DEFAULT_PLAYERS[0]!, action })
  const places = Object.keys(scene)
  const clickable = places.filter((pos) => isClickable(scene[pos]!))
  const items = parts.filter(({ name }) => usable.has(name)).map(({ name, item }) => item ?? nameOf(name))
  for (let count = 0; count < actions && places.length; count++) {
    const what = random()
    if (what < 0.65 && clickable.length) act({ kind: "use", pos: parsePos(pick(clickable)), face: "up" })
    else if (what < 0.8) act({ kind: "break", pos: parsePos(pick(places)) })
    else {
      act({ kind: "hold", item: pick(items), count: 1 })
      act({ kind: "use", pos: parsePos(pick(places)), face: pick(FACES) as Face })
    }
    steps.push({ kind: "step", ticks: pick(TICKS) })
  }
  steps.push({ kind: "step", ticks: LAST_TICKS })
  return { players: [...DEFAULT_PLAYERS], scene, steps }
}
