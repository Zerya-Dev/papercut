import { type Context, test } from "mpt"
import { field, news } from "./data/creeper.ts"
import { night } from "./data/mobs.ts"

/** What lies there afterwards, by name, and the experience beside it. */
const left = ({ player }: Context, known: Set<string>) =>
  [...player.entities("item"), ...player.entities("experience_orb")]
    .filter(({ name }) => !known.has(name))
    .map(({ name, equipment, points }) => (known.add(name), equipment.item ?? `${points} experience`))
    .sort()

type Killer = "a skeleton" | "a zombie" | "a player" | "a player with Looting 3" | "a command"

/** Six creepers die one after another from the same sequence of loot. */
async function die(context: Context, killer: Killer, seed: number, world: string): Promise<void> {
  const { scene, player, step, check } = context
  await field(context)
  await night(context)
  await player.command("gamemode survival")
  await player.command(`random reset minecraft:entities/creeper ${seed}`)
  await context.server.worldRandom(world)
  await player.moveTo("-4.5 1 0.5", { yaw: -90, pitch: 0, ground: true })
  if (killer === "a player with Looting 3") await player.give("wooden_sword[enchantments={looting:3}]", 1, { slot: "weapon.mainhand" })
  const other = killer === "a skeleton" ? "skeleton" : killer === "a zombie" ? "zombie" : undefined
  if (other) await scene.spawn(other, "-4.5 1 6.5", "{NoAI:1b}", { seed: "2" })
  await step(3)
  const known = new Set<string>()
  const all: string[][] = []
  for (let number = 1; number <= 6; number++) {
    const z = number - 3.5
    const creeper = await scene.spawn("creeper", `6.5 1 ${z}`, "{NoAI:1b}", { seed: "1" })
    await step(2)
    if (killer === "a command") await player.command("kill @e[type=creeper]")
    else await player.command(`damage @e[type=creeper,limit=1] 100 minecraft:mob_attack by ${other ? `@e[type=${other},limit=1]` : "@s"}`)
    await step(2)
    const items = left(context, known)
    await step(22)
    all.push([...items, ...left(context, known)])
    await player.command("kill @e[type=item]")
    await player.command("kill @e[type=experience_orb]")
    await step(2)
    if (number === 1) check("what the player is sent of the first", news(player).filter((probe) => (probe as { entity?: string }).entity === creeper || (probe as { kind: string }).kind === "sound"))
  }
  check("left", all)
}

// Orbs of one size may merge by entity id, which no two servers share: the player's world seeds avoid that.
for (const [killer, seed, world] of [
  ["a skeleton", 1, "21"], ["a skeleton", 2, "21"], ["a zombie", 1, "21"], ["a player", 1, "22"], ["a player with Looting 3", 1, "22"], ["a command", 1, "21"],
] as const) {
  test(`creeper: drops when ${killer} kills it, sequence ${seed}`, (context) => die(context, killer, seed, world))
}
