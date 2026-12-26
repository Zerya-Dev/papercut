import { expect, test } from "vitest"
import { Machine } from "../src/machine/machine.ts"
import { allRenderers, attempt } from "./entities.ts"
import { differences, GAME, judged, openJar, WITHOUT_GAME } from "./game.ts"
import { modelsIn, partsOf, stateAt, stateFor } from "./models.ts"
import { type Moment, momentsFor } from "./moments.ts"

/** These turn with quaternions. Ours are calculated with double numbers, those of the game with floats. */
const TURNED = /(PlayerCapeModel|EndCrystalModel)$/
const TOLERANCE = 1e-4

type Moved = { model: string; state: string; moments: Record<string, unknown> }

test.skipIf(!GAME)(`every model moves as in Java${GAME ? "" : ` (${WITHOUT_GAME})`}`, async () => {
  const machine = new Machine(await openJar())
  const moments: Record<string, Record<string, Moment>> = {}
  const models = [...allRenderers(machine)].flatMap(([entity, renderer]) => {
    const given = machine.call(renderer, "createRenderState").cls
    return [...modelsIn(machine, renderer)].map(([path, model]) => {
      const state = stateFor(machine, model, given)
      moments[state] ??= momentsFor(machine, state)
      return { entity, path, model, state }
    })
  })

  const theirs = await judged<Record<string, Record<string, Moved>>>("movements", moments)
  const named = (name: string) => name.replaceAll("/", ".")
  const held = Object.entries(theirs).flatMap(([entity, each]) => Object.entries(each).map(([path, { model, state }]) => [entity, path, model, state].join(" ")))
  expect(models.map(({ entity, path, model, state }) => [entity, path, named(model.cls.name), named(state)].join(" ")).sort()).toEqual(held.sort())
  expect(models.length).toBeGreaterThan(400)

  const wrong = models.flatMap(({ entity, path, model, state }) => Object.entries(moments[state]!).flatMap(([name, moment]) => {
    const ours = attempt(() => {
      machine.refill()
      machine.call(model, "setupAnim", stateAt(machine, state, moment))
      return partsOf(machine, machine.call(model, "root"))
    })
    return differences(ours, theirs[entity]![path]!.moments[name], TURNED.test(model.cls.name) ? TOLERANCE : 0).slice(0, 1).map((first) => `${entity}${path} at ${name}: ${first}`)
  }))
  expect([wrong.length, wrong.slice(0, 20)]).toEqual([0, []])
})
