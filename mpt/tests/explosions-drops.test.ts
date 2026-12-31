import { type Context, test } from "mpt"
import { arena, slab, summon } from "./data/explosions.ts"
import { at, box } from "./data/spawning.ts"

/** Which blocks go, what they leave and where it lands hang on the world's source. */
async function broken(context: Context, blocks: Record<string, string>, seed: string, before: string[] = []): Promise<void> {
  await arena(context, blocks, "air")
  await context.step(2)
  for (const command of ["gamerule block_drops true", ...before]) {
    await context.player.command(command)
    await context.step()
  }
  await context.server.worldRandom(seed)
  await summon(context, 0.5, 1, 0.5, "{fuse:0}")
  await context.step(1)
}

const stacks = (context: Context) =>
  context.player
    .saw("entity")
    .flatMap((probe) => (probe.change === "equip" && probe.slot === "item" ? [`${probe.item} ${probe.count}`] : []))
    .sort()

/**
 * In the order in which they came. A block's drop takes its sideways speed from its own source, which nothing sets, so
 * only the first `whole` of them, thrown out of a container, are told with all of their speed.
 */
const lying = async ({ server }: Context, whole: number) =>
  (await server.entities("item"))
    .toSorted((a, b) => a.id - b.id)
    .map((item, index) => `${item.pos.join(" ")} | ${index < whole ? item.velocity?.join(" ") : item.velocity?.[1]}`)

const FLOOR = slab("obsidian")
const WOOL = { ...FLOOR, ...box("white_wool", [-2, 1, -2], [2, 2, 2]) }
const CHEST = { ...FLOOR, "2 1 0": "chest" }
const FILL = [
  `item replace block ${at(2, 1, 0)} container.0 with diamond 64`,
  `item replace block ${at(2, 1, 0)} container.5 with cobblestone 7`,
  `item replace block ${at(2, 1, 0)} container.26 with oak_planks 30`,
]

const SCENES: Record<string, [blocks: Record<string, string>, seed: string, before?: string[]]> = {
  "fifty blocks of wool": [WOOL, "501"],
  "fifty blocks of wool with decay": [WOOL, "501", ["gamerule tnt_explosion_drop_decay true"]],
  "blocks of several kinds": [{ ...FLOOR, ...box("dirt", [1, 1, -2], [2, 2, 2]), ...box("oak_planks", [-2, 1, -2], [-1, 2, 2]) }, "502"],
  "a chest with contents": [CHEST, "503", FILL],
  "a torch and a rail that lose their support": [{ ...FLOOR, "2 1 0": "dirt", "2 2 0": "torch", "-2 1 0": "dirt", "-2 2 0": "rail" }, "504"],
  "glass and a shulker box": [{ ...FLOOR, "1 1 0": "glass", "-1 1 0": "shulker_box", "0 1 1": "glass" }, "505"],
}

for (const [name, [blocks, seed, before]] of Object.entries(SCENES)) {
  test(`explosions: what is left of ${name}, in stacks`, async (context) => {
    await broken(context, blocks, seed, before)
    await context.step(2)
    context.check("stacks", stacks(context))
  })
}

for (const name of ["fifty blocks of wool", "fifty blocks of wool with decay", "a chest with contents"]) {
  test(`explosions: where the drops of ${name} are`, async (context) => {
    const [blocks, seed, before] = SCENES[name]!
    await broken(context, blocks, seed, before)
    const all = (await context.server.entities("item")).length
    context.check("at once", await lying(context, name === "a chest with contents" ? all - 1 : 0))
    context.check("source after", await context.server.worldRandom())
  })
}
