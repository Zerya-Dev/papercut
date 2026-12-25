import type { Difference, Outcome } from "./protocol.ts"

/** Ends a run with an outcome other than `fail`, which only a comparison can give. */
export class Failure extends Error {
  readonly outcome: Outcome

  constructor(outcome: Outcome, message: string) {
    super(message)
    this.outcome = outcome
  }
}

/** The run cannot go on because of what the players saw, so the comparison decides. */
export class Stopped extends Error {
  readonly difference: Difference

  constructor(difference: Difference) {
    super(`tick ${difference.tick}, ${difference.where}: expected ${difference.expected}, got ${difference.actual}`)
    this.difference = difference
  }
}

/** Something happens where no player sees it. What was seen up to then still counts. */
export class OutOfSight extends Failure {
  readonly tick: number

  constructor(tick: number, message: string) {
    super("error", message)
    this.tick = tick
  }
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
