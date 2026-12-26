import type { Expression, Locals, Value } from "./values.ts"

/** A value on the stack that is not calculated yet. */
export interface Entry {
  run: Expression
  /** Long and double numbers count twice in some instructions. */
  isWide: boolean
  /** Whether it reads fields or arrays, which a later instruction can change. */
  isLoose: boolean
  /** The local variables that it reads. */
  reads: readonly number[]
}

/**
 * The stack of Java while a block is joined. Its entries stay expressions as long as nothing can change what they read,
 * so that `a * b + c` becomes one function instead of six steps.
 */
export class Stack {
  readonly entries: Entry[]
  readonly statements: ((locals: Locals) => void)[] = []
  /** The next place that nothing uses. */
  free: number

  /** Places from `free` on belong to this stack. */
  constructor(entries: Entry[], free: number) {
    this.entries = entries
    this.free = free
  }

  push(run: Expression, isWide = false, from: readonly Entry[] = [], isLoose = false) {
    this.entries.push({ run, isWide, isLoose: isLoose || from.some((entry) => entry.isLoose), reads: from.flatMap(({ reads }) => reads) })
  }

  pop(): Entry {
    const entry = this.entries.pop()
    if (!entry) throw new Error("the class file takes more from the stack than there is")
    return entry
  }

  popAll(amount: number): Entry[] {
    if (amount > this.entries.length) throw new Error("the class file takes more from the stack than there is")
    return this.entries.splice(this.entries.length - amount)
  }

  /** The upper entries that fill so many places. */
  popPlaces(places: number): Entry[] {
    const entries: Entry[] = []
    for (let left = places; left > 0;) {
      const entry = this.pop()
      left -= entry.isWide ? 2 : 1
      entries.unshift(entry)
    }
    return entries
  }

  /** Something that changes objects. Everything that was read before has to be read before it. */
  act(statement: (locals: Locals) => void) {
    this.settle((entry) => entry.isLoose)
    this.statements.push(statement)
  }

  /** The same, with a value that comes out of it. */
  actFor(run: Expression, isWide: boolean) {
    const place = this.free++
    this.act((locals) => { locals[place] = run(locals) })
    this.entries.push({ run: (locals) => locals[place], isWide, isLoose: false, reads: [] })
  }

  store(variable: number, run: Expression) {
    this.settle(({ reads }) => reads.includes(variable))
    this.statements.push((locals) => { locals[variable] = run(locals) })
  }

  /** Calculates the uppermost value now, because it is needed more than once. */
  fix(entry: Entry): Entry {
    const place = this.free++
    const { run } = entry
    this.statements.push((locals) => { locals[place] = run(locals) })
    return { run: (locals) => locals[place], isWide: entry.isWide, isLoose: false, reads: [] }
  }

  private settle(isAffected: (entry: Entry) => boolean) {
    for (const [index, entry] of this.entries.entries()) if (isAffected(entry)) this.entries[index] = this.fix(entry)
  }

  /** Brings what is left to the places where the next block looks for it. */
  leave(first: number) {
    const runs = this.entries.map(({ run }) => run)
    if (runs.length === 1) {
      const [run] = runs as [Expression]
      this.statements.push((locals) => { locals[first] = run(locals) })
    } else if (runs.length) {
      this.statements.push((locals) => {
        const values: Value[] = runs.map((run) => run(locals))
        for (const [index, value] of values.entries()) locals[first + index] = value
      })
    }
  }
}
