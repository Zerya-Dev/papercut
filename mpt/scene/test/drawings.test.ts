import { expect, test } from "vitest"
import { draw } from "../src/drawn.ts"
import { Machine } from "../src/machine/machine.ts"
import { allRenderers, attempt } from "./entities.ts"
import { differences, GAME, judged, openJar, WITHOUT_GAME } from "./game.ts"
import { stateAt } from "./models.ts"
import { type Moment, momentsFor } from "./moments.ts"

const TOLERANCE = 1e-4
/** Some of their moments need the graphics card or resource packs, in Java too. */
const NEED_MORE = ["fishing_bobber", "llama", "trader_llama"]

test.skipIf(!GAME)(`every renderer draws the models, textures and tints of Java${GAME ? "" : ` (${WITHOUT_GAME})`}`, async () => {
  const machine = new Machine(await openJar())
  const moments: Record<string, Record<string, Moment>> = {}
  const entities = [...allRenderers(machine)].map(([entity, renderer]) => {
    const state = machine.call(renderer, "createRenderState").cls.name
    moments[state] ??= momentsFor(machine, state)
    return { entity, renderer, state }
  })
  const theirs = await judged<Record<string, Record<string, unknown>>>("drawings", moments)
  const wrong: string[] = []
  for (const { entity, renderer, state } of entities) {
    for (const [name, moment] of Object.entries(moments[state]!)) {
      const ours = attempt(() => draw(machine, renderer, stateAt(machine, state, moment))
        .map(({ model, texture = "", tint, matrix }) => ({ model: model.replaceAll("/", "."), texture, tint, matrix })))
      const java = theirs[entity]![name]
      if (typeof ours === "string" && typeof java === "string" && NEED_MORE.includes(entity)) continue
      wrong.push(...differences(ours, java, TOLERANCE).slice(0, 1).map((first) => `${entity} at ${name}: ${first}`))
    }
  }
  expect([wrong.length, wrong.slice(0, 20)]).toEqual([0, []])
})
