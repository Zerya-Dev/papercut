import type { Context, Player } from "mpt"
import { at } from "./spawning.ts"

/** The middle of chunk k along x. */
export const x = (k: number) => 16 * k + 7

/** A furnace about to go out, a repeater about to fire, farmland that dries and a pig that only counts its ticks. */
function parts(k: number) {
  return {
    floor: [`${x(k) - 3} -1 -1`, `${x(k) + 3} -1 9`],
    farm: [`${x(k) - 3} 0 5`, `${x(k) + 3} 0 8`],
    furnace: `${x(k) - 2} 0 0`,
    power: `${x(k) - 1} 0 2`,
    repeater: `${x(k)} 0 2`,
    pig: `${x(k)} 0 0.5`,
  }
}

export async function build({ scene }: Context, ks: number[]) {
  const blocks: Record<string, string> = {}
  for (const k of ks) {
    for (let i = -3; i <= 3; i++) {
      for (let z = -1; z <= 9; z++) blocks[`${x(k) + i} -1 ${z}`] = "stone"
      for (let z = 5; z <= 8; z++) blocks[`${x(k) + i} 0 ${z}`] = "farmland[moisture=7]"
    }
    blocks[parts(k).furnace] = "furnace[lit=true]"
  }
  await scene.place(blocks)
  for (const k of ks) await scene.spawn("pig", parts(k).pig, "{NoAI:1b}")
}

const block = (place: string) => at(...(place.split(" ").map(Number) as [number, number, number]))

/** The same for a chunk out of the reach of `scene.place`, by commands of a player who stands there. */
export async function buildFar(builder: Player, step: Context["step"], k: number) {
  const { floor, farm, furnace } = parts(k)
  await builder.command(`tp @s ${at(x(k), 2, 0)}`)
  await step(2)
  await builder.command(`fill ${block(floor[0]!)} ${block(floor[1]!)} stone`)
  await builder.command(`fill ${block(farm[0]!)} ${block(farm[1]!)} farmland[moisture=7]`)
  await builder.command(`setblock ${block(furnace)} furnace[lit=true]`)
  await builder.command(`summon pig ${at(x(k), 0, 0.5)} {NoAI:1b}`)
  await step(1)
}

/** Five ticks of fire and one tick of the repeater are left after this step, and random ticks are many. */
export async function arm(player: Player, step: Context["step"], ks: number[]) {
  for (const k of ks) {
    const { furnace, power, repeater } = parts(k)
    await player.command(`data merge block ${block(furnace)} {lit_time_remaining:5,lit_total_time:100}`)
    await player.command(`setblock ${block(repeater)} repeater[facing=west,delay=1]`)
    await player.command(`setblock ${block(power)} redstone_block`)
  }
  await player.command("gamerule random_tick_speed 1000")
  await step(1)
}

const moisture = new Map<string, number>()

/**
 * `age` counts the ticks a pig had since it was loaded. Blocks are asked only where it is, so that asking loads nothing.
 * Which farmland a random tick hits differs between runs, so only whether any dried since the last reading is told.
 */
export async function read({ server }: Context, k: number, options?: { in: string }) {
  const { furnace, repeater } = parts(k)
  const pig = (await server.entities("pig", options)).find((pig) => Math.floor((pig.pos[0] + 1) / 16) === k)
  if (!pig) return `${k}: not there`
  const lit = (await server.block(furnace, options)).includes("lit=true")
  const powered = (await server.block(repeater, options)).includes("powered=true")
  let wet = 0
  for (let i = -3; i <= 3; i++) {
    for (let z = 5; z <= 8; z++) wet += Number(/moisture=(\d)/.exec(await server.block(`${x(k) + i} 0 ${z}`, options))?.[1] ?? 0)
  }
  const key = `${options?.in ?? ""} ${k}`
  const before = moisture.get(key)
  moisture.set(key, wet)
  const dried = before === undefined || wet === before ? "" : ", farmland drier"
  return `${k}: age ${pig.age}, furnace ${lit ? "lit" : "out"}, repeater ${powered ? "on" : "off"}${dried}`
}

/** Before the server stops: the next reading of each chunk is compared with this one. */
export async function remember(context: Context, ks: number[]) {
  moisture.clear()
  for (const k of ks) await read(context, k)
}

export async function watch(context: Context, ks: number[], ticks: number, options?: { in: string }) {
  const seen: string[] = []
  for (let tick = 1; tick <= ticks; tick++) {
    await context.step(1)
    for (const k of ks) seen.push(`tick ${tick}, chunk ${await read(context, k, options)}`)
  }
  return seen
}
