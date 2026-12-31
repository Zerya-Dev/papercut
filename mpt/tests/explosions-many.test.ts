import { type Context, test } from "mpt"
import { arena, blasts, follow } from "./data/explosions.ts"

/** Stage 3. Nothing is taken from obsidian, so places and speeds do not hang on the world's source. */
async function spawned(context: Context, all: readonly [pos: string, fuse: number][], ticks: readonly number[]): Promise<void> {
  await arena(context)
  await context.step(2)
  for (const [pos, fuse] of all) await context.scene.spawn("tnt", pos, `{fuse:${fuse}}`)
  await follow(context, ticks)
  context.check("explosions", blasts(context.player))
}

const HERE = "0.5 1 0.5"
const times = (count: number, pos: string, fuse: number) => Array.from({ length: count }, (): [string, number] => [pos, fuse])
const TICKS = [1, 2, 3, 4, 5, 8, 12]

const SCENES: Record<string, [string, number][]> = {
  "two in one place with equal fuses": times(2, HERE, 3),
  "two in one place, one exploding first": [[HERE, 3], [HERE, 20]],
  "two side by side, one exploding first": [[HERE, 3], ["1.5 1 0.5", 20]],
  "two, one above the other": [[HERE, 3], ["0.5 2 0.5", 20]],
  "one that had its turn before the explosion": [[HERE, 20], ["2.5 1 0.5", 3]],
  "one that has its turn after the explosion": [["2.5 1 0.5", 3], [HERE, 20]],
  "three in a row with fuses 1, 1 and 2": [[HERE, 1], ["1.5 1 0.5", 1], ["2.5 1 0.5", 2]],
  "ten in one place and one beside them": [...times(10, HERE, 3), ["3.5 1 0.5", 20]],
  "five in one place that throw one that flies": [...times(5, HERE, 3), ["1.3 1 0.9", 40]],
}

for (const [name, all] of Object.entries(SCENES)) {
  test(`explosions: many TNT, ${name}`, (context) => spawned(context, all, TICKS))
}

test("explosions: many TNT, a hundred in one place", (context) =>
  spawned(context, [...times(99, HERE, 3), ["2.5 1 0.5", 20]], [1, 3, 4, 10]))

test("explosions: many TNT, a hundred in a square", (context) =>
  spawned(
    context,
    Array.from({ length: 100 }, (_, i): [string, number] => [`${(i % 10) * 0.5 - 2} 1 ${Math.floor(i / 10) * 0.5 - 2}`, 3 + (i % 4)]),
    [1, 3, 4, 5, 6, 10],
  ))
