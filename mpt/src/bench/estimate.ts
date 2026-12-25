export interface Mode {
  rounds: number
  warmUpSeconds: number
  seconds: number
  /** The smallest share that counts as a difference. */
  least: number
}

/** With a single round nobody sees how much a number moves by itself. */
export const LEAST_ROUNDS = 2

export const QUICK: Mode = { rounds: LEAST_ROUNDS, warmUpSeconds: 3, seconds: 4, least: 0.25 }
export const FULL: Mode = { rounds: 20, warmUpSeconds: 60, seconds: 60, least: 0.05 }
/** The first round is thrown away: the disk and the test players are still cold. */
export const COLD_ROUNDS = 1

/** Guesses until the first round is over: a start with all joins, and what a scene takes besides its measuring. */
const START_SECONDS = 15
const SCENE_SECONDS = 5

export const guessRound = ({ warmUpSeconds, seconds }: Pick<Mode, "warmUpSeconds" | "seconds">, scenes: number): number =>
  START_SECONDS + scenes * (warmUpSeconds + seconds + SCENE_SECONDS)

export const guessWhole = (mode: Mode, engines: number, scenes: number): number => (mode.rounds + COLD_ROUNDS) * engines * guessRound(mode, scenes)

export function duration(seconds: number): string {
  const minutes = Math.ceil(seconds / 60)
  return minutes < 90 ? `about ${minutes} ${minutes === 1 ? "minute" : "minutes"}` : `about ${(minutes / 60).toFixed(1)} hours`
}
