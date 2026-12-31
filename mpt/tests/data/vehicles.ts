import type { Context, InnerEntity, Player } from "mpt"

type Server = Context["server"]
import { answers } from "./answers.ts"

type Step = (ticks: number) => Promise<void>

/** Everything but players, in the order in which it came, items last and without their random flight. */
export async function there(server: Server): Promise<string[]> {
  const all = (await server.entities()).filter((entity) => entity.type !== "player" && entity.type !== "experience_orb")
  all.sort((a, b) => a.id - b.id)
  const number = new Map(all.map((entity, index) => [entity.id, `${entity.type}#${index}`]))
  return all.map((entity: InnerEntity) =>
    entity.type === "item"
      ? "item"
      : [entity.type, `at ${entity.pos.join(" ")}`, `going ${entity.velocity?.join(" ")}`, `yaw ${entity.yaw}`,
          entity.ground ? "ground" : "air", entity.vehicle !== undefined && `on ${number.get(entity.vehicle) ?? "a player"}`]
          .filter(Boolean).join(" "))
}

/** One line for every entity in every tick. */
export async function trace(server: Server, step: Step, ticks: number, from = 0): Promise<string[]> {
  const seen: string[] = []
  for (let tick = from; tick < from + ticks; tick++) {
    await step(1)
    for (const line of await there(server)) seen.push(`${tick}: ${line}`)
  }
  return seen
}

export const items = async (context: { player: Player; step: Step }) => answers(context as never, ["execute as @e[type=item] run data get entity @s Item"])

export type Blocks = Record<string, string>

/** A basin of stone from x1 to x2 and z1 to z2 inside, filled up to `depth` above the floor at y 0. */
export function basin([x1, z1]: [number, number], [x2, z2]: [number, number], depth = 2, water = "water", bottom = "stone"): Blocks {
  const blocks: Blocks = {}
  for (let x = x1 - 1; x <= x2 + 1; x++)
    for (let z = z1 - 1; z <= z2 + 1; z++) {
      const wall = x < x1 || x > x2 || z < z1 || z > z2
      blocks[`${x} 0 ${z}`] = wall ? "stone" : bottom
      for (let y = 1; y <= depth; y++) blocks[`${x} ${y} ${z}`] = wall ? "stone" : water
    }
  return blocks
}

export function strip(block: string, [x1, z1]: [number, number], [x2, z2]: [number, number], y = 0): Blocks {
  const blocks: Blocks = {}
  for (let x = x1; x <= x2; x++) for (let z = z1; z <= z2; z++) blocks[`${x} ${y} ${z}`] = block
  return blocks
}
