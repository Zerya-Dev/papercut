import { type Context, type InnerEntity, test } from "mpt"

/** In water a mob decides at random in each tick whether it swims up. */
const SEED = "42"

const CANNOT_WALK = "attributes:[{id:movement_speed,base:0}]"

const inside = ({ pos, velocity, ground, fall, health, yaw, head, goals, random }: InnerEntity) =>
  ({ pos, velocity, ground, fall, health, yaw, head, goals, random })

async function everyTick({ server, step, check }: Context, name: string, ticks: number): Promise<void> {
  const seen: unknown[] = []
  for (let done = 0; done < ticks; done++) {
    await step(1)
    seen.push((await server.entities("cow")).map(inside))
  }
  check(name, seen)
}

/** `4 1..2 0` is two blocks. */
function filled(state: string, area: string): Record<string, string> {
  const [xs, ys, zs] = area.split(" ").map((range) => {
    const [from, to = from] = range.split("..").map(Number) as [number, number?]
    return Array.from({ length: to! - from + 1 }, (_, index) => from + index)
  }) as [number[], number[], number[]]
  return Object.fromEntries(xs.flatMap((x) => ys.flatMap((y) => zs.map((z) => [`${x} ${y} ${z}`, state]))))
}

interface Case { at?: string; seed?: string; data?: string; blocks?: [string, string][]; ticks?: number }

const walls = (height: number): [string, string][] =>
  [["glass", `0 1..${height} 0..4`], ["glass", `4 1..${height} 0..4`], ["glass", `1..3 1..${height} 0`], ["glass", `1..3 1..${height} 4`]]
const ladder = (area: string): [string, string][] => [["stone", "2 1..6 3"], ["ladder[facing=north]", area]]
const pool = (fluid: string): [string, string][] => [...walls(4), [fluid, "1..3 1..4 1..3"]]

const CASES: Record<string, Case> = {
  "rests in the air": {},
  "rests in the air, a calf": { data: "Age:-6000" },
  "rests in the air, without a mind": { data: "NoAI:1b" },
  "has the flag as a number that is not 1": { data: "NoGravity:5" },
  "has the flag 0": { data: "NoGravity:0b" },
  "has a gravity of its own": { data: "attributes:[{id:gravity,base:0.5}]" },
  "has a gravity of its own that lifts it": { data: "attributes:[{id:gravity,base:-0.5}]" },
  "glides aside": { data: "Motion:[0.4d,0d,-0.2d]", ticks: 60 },
  "glides up": { data: "Motion:[0.1d,0.5d,0d]", ticks: 60 },
  "glides down in the air": { at: "2.5 12.3 2.5", data: "Motion:[0d,-0.1d,0d]", ticks: 60 },
  "glides without a mind": { data: "NoAI:1b,Motion:[0.4d,0.2d,0d]" },
  "is hardly moved": { data: "Motion:[0.0031d,0.0031d,0d]" },
  "stands on the ground": { at: "2.5 1 2.5" },
  "sinks to the ground": { at: "2.5 1.5 2.5", data: "Motion:[0.2d,-0.3d,0d]" },
  "is thrown to the ground": { at: "2.5 9 2.5", data: "Motion:[0d,-2d,0d]" },
  "is thrown onto slime": { at: "2.5 9 2.5", data: "Motion:[0d,-1d,0d]", blocks: [["slime_block", "0..4 0 0..4"]], ticks: 80 },
  "is thrown onto a bed": { at: "2.5 6 2.5", data: "Motion:[0d,-1d,0d]", blocks: [["red_bed[part=foot,facing=south]", "2 1 2"]], ticks: 60 },
  "slides over stone": { at: "2.5 1 2.5", data: "Motion:[0.5d,0d,0d]" },
  "slides over packed ice": { at: "2.5 1 2.5", data: "Motion:[0.5d,0d,0d]", blocks: [["packed_ice", "0..9 0 0..4"]] },
  "slides over slime": { at: "2.5 1 2.5", data: "Motion:[0.5d,0d,0d]", blocks: [["slime_block", "0..9 0 0..4"]] },
  "sinks onto slime while it slides": { at: "2.5 1 2.5", data: "Motion:[0.4d,-0.1d,0d]", blocks: [["slime_block", "0..9 0 0..4"]] },
  "sinks onto blue ice while it slides": { at: "2.5 1 2.5", data: "Motion:[0.4d,-0.1d,0d]", blocks: [["blue_ice", "0..9 0 0..4"]] },
  "is thrown onto hay": { at: "2.5 9 2.5", data: "Motion:[0d,-1d,0d]", blocks: [["hay_block", "0..4 0 0..4"]] },
  "slides over slime under water": { at: "1.5 1 2.5", data: `${CANNOT_WALK},Motion:[0.2d,-0.1d,0d]`, blocks: [["slime_block", "1..3 0 1..3"], ...pool("water")], ticks: 20 },
  "slides over slime under lava": { at: "1.5 1 2.5", data: `${CANNOT_WALK},Motion:[0.2d,-0.1d,0d]`, blocks: [["slime_block", "1..3 0 1..3"], ...pool("lava")], ticks: 20 },
  "slides over soul sand": { at: "2.5 1 2.5", data: "Motion:[0.5d,0d,0d]", blocks: [["soul_sand", "0..9 0 0..4"]] },
  "is stopped by a ceiling": { at: "2.5 3 2.5", data: "Motion:[0d,0.6d,0d]", blocks: [["stone", "0..4 6 0..4"]] },
  "is stopped by a wall": { at: "2.5 3 2.5", data: "Motion:[0.6d,0d,0d]", blocks: [["stone", "4 1..6 0..4"]] },
  "is in water": { at: "2.5 1.5 2.5", blocks: pool("water"), ticks: 120 },
  "is in water without a mind": { at: "2.5 1.5 2.5", data: "NoAI:1b", blocks: pool("water") },
  "is in water without a mind and has a speed": { at: "2.5 2.5 2.5", data: "NoAI:1b,Motion:[0d,-0.2d,0d]", blocks: pool("water") },
  "sinks into water": { at: "2.5 7 2.5", data: "Motion:[0d,-0.6d,0d]", blocks: pool("water"), ticks: 80 },
  "touches water with its feet": { at: "2.5 4.7 2.5", blocks: pool("water") },
  "is in a current": { at: "2.5 1 2.5", blocks: [["stone", "0..9 1..2 1"], ["stone", "0..9 1..2 3"], ["stone", "0 1..2 2"], ["water", "1 1 2"]], ticks: 80 },
  "is in lava": { at: "2.5 1.5 2.5", seed: "1", data: "attributes:[{id:max_health,base:100}],Health:100f", blocks: pool("lava"), ticks: 24 },
  "is in lava without a mind": { at: "2.5 1.5 2.5", data: "NoAI:1b", blocks: pool("lava") },
  "rests in a cobweb": { at: "2.5 3 2.5", blocks: [["cobweb", "2 3 2"]] },
  "sinks into a cobweb": { at: "2.5 4.5 2.5", data: "Motion:[0.1d,-0.4d,0d]", blocks: [["cobweb", "2 1..3 2"]] },
  "rests on a ladder": { at: "2.5 3 2.2", blocks: ladder("2 1..6 2") },
  "goes down a ladder": { at: "2.5 6 2.2", data: "Motion:[0d,-0.8d,0d]", blocks: ladder("2 1..6 2"), ticks: 60 },
  "glides up and aside on a ladder": { at: "2.5 2 2.2", data: "Motion:[0.4d,0.6d,0d]", blocks: ladder("2 1..6 2") },
  "glides against a ladder": { at: "2.5 3 2.2", data: "Motion:[0d,0d,0.4d]", blocks: ladder("2 1..6 2") },
  "glides against a ladder in water": { at: "2.5 1.4 2.2", data: "Motion:[0d,0d,0.4d]", blocks: [...pool("water"), ...ladder("2 1..4 2").map(([state, area]): [string, string] => [state.replace("]", ",waterlogged=true]"), area])] },
  "goes down a vine": { at: "2.5 6 2.5", data: "Motion:[0d,-0.8d,0d]", blocks: [["stone", "2 1..6 3"], ["vine[south=true]", "2 1..6 2"]] },
  "goes down past a trapdoor over a ladder": { at: "2.5 4.9 2.2", data: "Motion:[0d,-0.8d,0d]", blocks: [...ladder("2 1..3 2"), ["oak_trapdoor[facing=north,open=true]", "2 4 2"]] },
  "goes down past a trapdoor beside a ladder": { at: "2.5 4.9 2.2", data: "Motion:[0d,-0.8d,0d]", blocks: [...ladder("2 1..3 2"), ["oak_trapdoor[facing=south,open=true]", "2 4 2"]] },
  "hangs in powder snow": { at: "2.5 3 2.5", data: "Motion:[0d,-0.2d,0d]", blocks: [["powder_snow", "1..3 1..4 1..3"]] },
  "hangs in a bubble column": { at: "2.5 1.5 2.5", data: "NoAI:1b", blocks: [["soul_sand", "2 0 2"], ...pool("water")] },
}

const field = async ({ scene, player }: Context, blocks: [string, string][] = []) => {
  await scene.floor("stone", { size: 21 })
  for (const [state, area] of blocks) await scene.place(filled(state, area))
  await player.moveTo("-3.5 1 -3.5")
}

const nbt = (data?: string) => `{${data?.includes("NoGravity") ? "" : "NoGravity:1b,"}${data ?? ""}}`

for (const [name, { at = "2.5 5.3 2.5", seed = SEED, data, blocks = [], ticks = 40 }] of Object.entries(CASES)) {
  test(`gravity: a cow without it ${name}`, { timeout: 60_000 }, async (context) => {
    await field(context, blocks)
    const cow = await context.scene.spawn("cow", at, nbt(data), { seed })
    await everyTick(context, "the cow", ticks)
    context.check("seen by a player", context.player.entity(cow))
  })
}

test("gravity: a cow without it does not walk to wheat", async (context) => {
  await field(context)
  await context.player.hold("wheat")
  await context.scene.spawn("cow", "2.5 1 2.5", nbt(), { seed: SEED })
  await everyTick(context, "the cow", 60)
})

test("gravity: a cow without it thinks as any other that cannot get away", { timeout: 60_000 }, async (context) => {
  await field(context)
  await context.scene.spawn("cow", "2.5 1 2.5", nbt(), { seed: "7" })
  await everyTick(context, "the cow", 400)
  context.check("the sounds", context.player.saw("sound"))
})

for (const [name, at] of [["on the ground", "2.5 1 2.5"], ["in the air", "2.5 1.3 2.5"]] as const) {
  test(`gravity: a cow without it is hit (${name})`, async (context) => {
    await field(context)
    await context.player.moveTo("0.5 1 2.5")
    await context.scene.spawn("cow", at, nbt(), { seed: SEED })
    await context.step(11)
    await context.player.attack("cow")
    await everyTick(context, "the cow", 100)
  })
}

test("gravity: a cow without it stays when the block below goes", async (context) => {
  await field(context, [["stone", "2 1 2"]])
  await context.scene.spawn("cow", "2.5 2 2.5", nbt(CANNOT_WALK), { seed: SEED })
  await context.step(5)
  await context.player.command("setblock 2 65 2 air")
  await everyTick(context, "the cow", 20)
})

test("gravity: two cows without it push each other apart", async (context) => {
  await field(context)
  await context.scene.spawn("cow", "2.5 4 2.5", nbt(), { seed: SEED })
  await context.scene.spawn("cow", "2.8 4.2 2.6", nbt(), { seed: "7" })
  await everyTick(context, "the cows", 60)
})
