import { type Context } from "mpt"
import { type Compound, type Tag } from "mpt/saved"

type Server = Context["server"]

/** Every entity with all digits, without its number. */
export async function inner(server: Server) {
  return (await server.entities()).map(({ id: _id, type, pos, velocity, yaw, pitch, age, health, random }) => ({
    type, pos: pos.join(" "), velocity: velocity?.join(" "), yaw, pitch, age, health, random,
  }))
}

export async function fly({ server, step, check }: Pick<Context, "server" | "step" | "check">, ticks: number, name = "tick") {
  for (let tick = 1; tick <= ticks; tick++) {
    await step(1)
    check(`${name} ${tick}`, await inner(server))
  }
}

/** Every projectile starts its random numbers at 1, 2, 3 and so on, and the world's at this seed. */
export async function seeded({ scene, server }: Pick<Context, "scene" | "server">, world = "11") {
  await scene.spawn("marker", "0 0 0", "{}", { seed: "1" })
  await server.worldRandom(world)
}

export async function others(server: Server) {
  // Nothing seeds the random numbers of an item, which decide which way it faces, or of primed TNT.
  return (await inner(server)).filter(({ type }) => type !== "marker").map((entity) => (entity.type === "item" ? { ...entity, yaw: undefined, random: undefined } : entity.type === "tnt" ? { ...entity, random: undefined } : entity))
}

export async function watch({ server, step, check }: Pick<Context, "server" | "step" | "check">, ticks: number, name = "tick") {
  for (let tick = 1; tick <= ticks; tick++) {
    await step(1)
    check(`${name} ${tick}`, await others(server))
  }
}

export const seed = { seed: "1" }

export async function load({ scene, player, step }: Context, block: string, item: string) {
  await scene.floor("stone", { size: 17 })
  await scene.place({ "0 2 0": block })
  await player.moveTo("-2.5 1 3.5")
  await player.command(`item replace block 1 66 1 container.4 with ${item}`)
  await step()
}

export const dispenserTold = ({ player }: Context) => ({
  entities: player.saw("entity").filter((probe) => !probe.entity.startsWith("player") && !probe.entity.startsWith("marker")).map((probe) => (probe.entity.startsWith("item") ? { ...probe, yaw: undefined } : probe)),
  sounds: player.saw("sound"),
  effects: player.saw("effect").map(({ tick, effect, data }) => `${tick} ${effect} ${data}`),
})

export async function dispense(context: Context, block: string, item: string, ticks: number) {
  await load(context, block, item)
  await seeded(context)
  await context.player.command("setblock 0 66 1 redstone_block")
  await watch(context, ticks)
  context.check("world random", await context.server.worldRandom())
  await context.player.command("data get block 1 66 1 Items")
  context.check("left", context.player.messageKeys().at(-1))
  context.check("told", dispenserTold(context))
}

export async function archer(context: Context, items: readonly (readonly [string, number])[], survival = true, pitch = -10) {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 33 })
  await player.moveTo("0.5 1 0.5", { yaw: -90, pitch, ground: true })
  if (survival) await player.command("gamemode survival")
  for (const [item, count] of items) await player.give(item, count)
  await step()
  await seeded(context)
}

export async function draw(context: Context, ticks: number, after = 3, name = "tick") {
  const { player, step, check } = context
  await player.useAhead(0.1)
  await step(ticks)
  await player.release()
  await watch(context, after, name)
  check(`${name} inventory`, player.inventory)
}

export const bowTold = ({ player }: Context) => ({
  entities: player.saw("entity").filter((probe) => probe.entity.startsWith("arrow")),
  sounds: player.saw("sound"),
})

export async function thrower(context: Context, item: string, count: number, { survival = true, yaw = -90, pitch = 0, blocks = {} as Record<string, string> } = {}) {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 33 })
  await scene.place(blocks)
  await player.moveTo("0.5 1 0.5", { yaw, pitch, ground: true })
  if (survival) await player.command("gamemode survival")
  await player.give(item, count)
  await step()
  await seeded(context)
}

export async function where({ player, step, check }: Context, name: string) {
  await player.command("data get entity @s Pos")
  await step()
  check(name, { pos: player.messages().at(-1), health: player.health, inventory: player.inventory })
}

export const throwTold = ({ player }: Context) => ({
  // Whether the player is told of itself before the first throw differs from run to run.
  entities: player.saw("entity").filter((probe) => !probe.entity.startsWith("marker") && !(probe.entity === "Tester" && probe.change === "state")),
  sounds: player.saw("sound"),
  effects: player.saw("effect").map(({ tick, effect, data }) => `${tick} ${effect} ${data}`),
})

export const STILL = "{NoAI:1b,PersistenceRequired:1b}"

export async function herd(context: Context, mobs: readonly (readonly [string, string, string?])[]) {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 33 })
  await player.moveTo("-6.5 1 0.5")
  await step()
  await seeded(context)
  for (const [index, [type, pos, data]] of mobs.entries()) await scene.spawn(type, pos, data ?? STILL, { seed: String(101 + index) })
}

export async function shootHerd(context: Context, mobs: readonly (readonly [string, string, string?])[], projectile: string, pos: string, data: string, ticks = 8) {
  await herd(context, mobs)
  await context.scene.spawn(projectile, pos, data, { seed: "7" })
  await watch(context, ticks)
  context.check("sounds", context.player.saw("sound"))
}

export const COW = ["cow", "0.5 1 3.5"] as const

export const fast = (z: number, more = "") => `{Motion:[0d,0.05d,${z}d]${more}}`

export const UUID = "UUID:[I;1,2,3,4]"

export const OWNED = ",Owner:[I;1,2,3,4]"

export async function yard(context: Context, blocks: Record<string, string> = {}) {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 17 })
  await scene.place(blocks)
  await player.moveTo("-3.5 1 -3.5")
  await step()
  await seeded(context)
}

export const arrow = (context: Context, pos: string, motion: string, more = "") => context.scene.spawn("arrow", pos, `{Motion:[${motion}]${more}}`, { seed: "7" })

export const DOWN = "0d,-0.6d,0d"

export function plain(tag: Tag): unknown {
  if (tag.type === "compound") return Object.fromEntries([...tag.value].sort().map(([key, inner]) => [key, plain(inner)]))
  if (tag.type === "list") return tag.value.map(plain)
  return typeof tag.value === "bigint" ? `${tag.value}` : tag.value
}

/** The fields of the only arrow, without the one that differs in every run. */
export function savedArrow(chunk: Compound | undefined): unknown[] {
  const found = (chunk && (plain(chunk) as { Entities?: Record<string, unknown>[] }).Entities) ?? []
  return found.filter((entity) => entity.id === "minecraft:arrow").map((entity) => ({ ...entity, UUID: undefined }))
}

export async function ontoBlock(context: Context, block: string, more = "", ticks = 6, pos = "0.5 2.5 0.5") {
  await yard(context, { "0 1 0": block })
  await arrow(context, pos, DOWN, more)
  for (let tick = 1; tick <= ticks; tick++) {
    await context.step(1)
    context.check(`tick ${tick}`, { block: context.player.block("0 1 0"), entities: await others(context.server) })
  }
}

export async function court(context: Context, blocks: Record<string, string> = {}, stand = "-5.5 1 -5.5") {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 33 })
  await scene.place(blocks)
  await player.moveTo(stand, { ground: true })
  await step()
  await seeded(context)
}

export const launch = (context: Context, type: string, pos: string, motion: string, more = "", seed = "7") => context.scene.spawn(type, pos, `{Motion:[${motion}]${more}}`, { seed })

export async function watchBlock(context: Context, ticks: number) {
  for (let tick = 1; tick <= ticks; tick++) {
    await context.step(1)
    context.check(`tick ${tick}`, { block: context.player.block("0 1 0"), entities: await others(context.server) })
  }
}
