import type { Instructions } from "../jar/instructions.ts"
import type { Entry } from "./stack.ts"
import type { Expression, Locals } from "./values.ts"

/** Instructions that run one after the other, joined into functions. */
export interface Block {
  /** How many instructions it stands for. */
  size: number
  statements: ((locals: Locals) => void)[]
  end: End
}

/** Either gives the index of the next block, or what the method returns. */
export interface End {
  isLast: boolean
  run: Expression
}

export const endsBlock = (name: string) => /^(if|goto$|switch$|athrow$|[ailfd]?return$)/.test(name)

/** Where blocks begin: at jumps, behind them, and where the reach of a handler begins or ends. */
export function beginnings({ list, handlers }: Instructions): number[] {
  const starts = new Set([0])
  for (const [index, { name, target, cases }] of list.entries()) {
    if (!endsBlock(name)) continue
    starts.add(index + 1)
    if (target >= 0) starts.add(target)
    for (const at of cases?.values() ?? []) starts.add(at)
  }
  for (const { from, to, at } of handlers) for (const index of [from, to, at]) starts.add(index)
  starts.delete(list.length)
  return [...starts].sort((a, b) => a - b)
}

/** The entries that the block before has left. Only their number and size is known, their place follows from it. */
export function stackAt(shape: boolean[], first: number): Entry[] {
  return shape.map((isWide, index) => ({ run: (locals) => locals[first + index], isWide, isLoose: false, reads: [] }))
}
