/** The `animation` part of a texture's `.mcmeta` file. */
export interface AnimationFile {
  frametime?: number
  frames?: (number | { index: number; time?: number })[]
}

export interface Playback {
  steps: { frame: number; until: number }[]
  /** In ticks, after which it starts again. */
  length: number
}

export function playback({ frametime = 1, frames }: AnimationFile, amount: number): Playback {
  const order = frames ?? Array.from({ length: amount }, (_, index) => index)
  let length = 0
  const steps = order
    .map((entry) => (typeof entry === "number" ? { index: entry, time: frametime } : { index: entry.index, time: entry.time ?? frametime }))
    .filter(({ index, time }) => index >= 0 && index < amount && time > 0)
    .map(({ index, time }) => ({ frame: index, until: (length += time) }))
  return { steps, length }
}

export function frameAt({ steps, length }: Playback, tick: number): number {
  const now = tick % length
  return steps.find(({ until }) => now < until)?.frame ?? 0
}
