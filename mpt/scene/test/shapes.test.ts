import { expect, test } from "vitest"
import { Machine } from "../src/machine/machine.ts"
import { bake, layersOf, type Part, partOf } from "../src/shapes.ts"
import { differences, GAME, judged, openJar, WITHOUT_GAME } from "./game.ts"

test.skipIf(!GAME)(`every layer has the shape that Java gives it${GAME ? "" : ` (${WITHOUT_GAME})`}`, async () => {
  const theirs = await judged<Record<string, Part>>("shapes")
  const machine = new Machine(await openJar())
  const ours = Object.fromEntries([...layersOf(machine)].map(([name, layer]) => [name, partOf(machine, bake(machine, layer))]))
  expect(Object.keys(ours).length).toBeGreaterThan(300)
  expect(differences(ours, theirs).slice(0, 20)).toEqual([])
})
