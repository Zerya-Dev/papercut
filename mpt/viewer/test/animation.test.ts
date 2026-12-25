import { expect, test } from "vitest"
import { frameAt, playback } from "../src/scene/animation.ts"

const frames = (...[file, amount]: Parameters<typeof playback>) => Array.from({ length: 8 }, (_, tick) => frameAt(playback(file, amount), tick))

test("an animated texture shows the frame of the tick", () => {
  expect(frames({}, 3)).toEqual([0, 1, 2, 0, 1, 2, 0, 1])
  expect(frames({ frametime: 2 }, 2)).toEqual([0, 0, 1, 1, 0, 0, 1, 1])
  expect(frames({ frametime: 2, frames: [1, { index: 0, time: 1 }, 9] }, 2)).toEqual([1, 1, 0, 1, 1, 0, 1, 1])
})
