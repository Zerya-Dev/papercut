import { randomFrom } from "../fuzz/generate.ts"

export class Random {
  readonly #next: () => number

  constructor(seed: number) {
    this.#next = randomFrom(seed)
  }

  /** A whole number between both, and they count. */
  between(from: number, to: number): number {
    return from + Math.floor(this.#next() * (to - from + 1))
  }

  pick<T>(list: readonly { weight: number; value: T }[]): T {
    let rest = this.#next() * list.reduce((sum, { weight }) => sum + weight, 0)
    return (list.find(({ weight }) => (rest -= weight) < 0) ?? list.at(-1)!).value
  }

  /** Any world seed, as a signed 64-bit integer. */
  worldSeed(): string {
    const half = () => BigInt(this.between(0, 2 ** 32 - 1))
    return BigInt.asIntN(64, (half() << 32n) | half()).toString()
  }
}
