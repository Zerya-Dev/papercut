import { type Context, test } from "mpt"
import { type Compound, compound, find, get, linesOf, list, SavedWorld, type Tag } from "mpt/saved"

/** The same list in a file may come in any order. */
function sorted(tag: Tag): Tag {
  if (tag.type === "compound") return compound(Object.fromEntries([...tag.value].map(([name, value]) => [name, sorted(value)])))
  if (tag.type !== "list") return tag
  return list(tag.value.map(sorted).sort((a, b) => nameOf(a).localeCompare(nameOf(b))))
}

const nameOf = (tag: Tag): string => {
  const id = find(tag, "id")
  return id?.type === "text" ? id.value : ""
}

const FIELDS = ["attributes", "active_effects", "Health"]

const kept = (being: Compound, fields = FIELDS): Record<string, string> =>
  Object.fromEntries(fields.flatMap((field) => {
    const tag = find(being, field)
    return tag ? linesOf(sorted(tag)).map(([path, value]) => [path ? `${field}.${path}` : field, value]) : [[field, "nothing"]]
  }))

/** Vanilla also writes attributes that it has only looked at. */
function withChangedAttributes(being: Compound): Compound {
  const attributes = find(being, "attributes")
  if (attributes?.type !== "list") return being
  return compound({ ...Object.fromEntries(being.value), attributes: list(attributes.value.filter((one) => find(one, "modifiers"))) })
}

async function answers({ player, step }: Context, commands: string[]): Promise<Record<string, string[]>> {
  const told: Record<string, string[]> = {}
  for (const command of commands) {
    const before = player.messageKeys().length
    await player.command(command)
    await step(1)
    told[command] = player.messageKeys().slice(before)
  }
  return told
}

/** What the commands say after each start, and what each server has put into the file. */
async function goThrough(context: Context, commands: string[], inFile: (world: SavedWorld) => Record<string, string>, more: () => unknown = () => undefined, last: () => Promise<unknown> = async () => undefined): Promise<void> {
  const { player, server, step, check } = context
  for (const time of ["first", "second"]) {
    await server.stop()
    check(`in the file of the ${time} server`, inFile(new SavedWorld(server.world)))
    await server.start()
    await player.join()
    await step(2)
    check(`after the ${time} restart`, await answers(context, commands))
    if (more() !== undefined) check(`health after the ${time} restart`, more())
    const end = await last()
    if (end !== undefined) check(`a hit after the ${time} restart`, end)
  }
  await server.stop()
  check("in the file of the last server", inFile(new SavedWorld(server.world)))
}

test("player: attributes and effects go through restarts", { timeout: 60_000 }, async (context) => {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 5, y: -1 })
  const commands = [
    // The second one of haste is weaker and longer, so it waits under the first.
    "effect give @s haste 1000 1", "effect give @s haste infinite 0", "effect give @s speed infinite 2 true",
    "attribute @s max_health base set 30", "attribute @s attack_speed modifier add test:quick 0.5 add_multiplied_total", "attribute @s luck base set 5",
    "effect give @s instant_health 1 1",
  ]
  for (const command of commands) await player.command(command)
  await step(3)
  await goThrough(
    context,
    ["max_health", "attack_speed", "luck"].flatMap((name) => [`attribute @s ${name} get`, `attribute @s ${name} base get`]),
    (world) => kept(world.read(world.files("players/data/*.dat")[0]!)),
    () => player.health,
  )
})

test("player: armor, its wear and yellow hearts go through restarts", { timeout: 60_000 }, async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 5, y: -1 })
  const commands = [
    "gamemode survival", "gamerule natural_health_regeneration false", "effect give @s absorption infinite 2", "effect give @s resistance infinite 0", "attribute @s armor modifier add test:own 1.5 add_value",
    "item replace entity @s armor.head with iron_helmet[damage=5,enchantments={respiration:3,protection:2}]", "item replace entity @s armor.chest with netherite_chestplate[damage=100]",
    "item replace entity @s armor.feet with iron_boots[damage=190]", "item replace entity @s weapon.mainhand with iron_sword[damage=7]",
  ]
  for (const command of commands) await player.command(command)
  await step(60)
  const hit = async (): Promise<unknown> => {
    await player.command("damage @s 8 mob_attack")
    await step(21)
    return { health: player.health, ...player.inventory }
  }
  check("a hit before", await hit())
  const names = ["armor", "armor_toughness", "knockback_resistance", "oxygen_bonus", "attack_damage", "max_absorption"]
  const inFile = (world: SavedWorld): Record<string, string> =>
    kept(withChangedAttributes(world.read(world.files("players/data/*.dat")[0]!)), [...FIELDS, "AbsorptionAmount"])
  await goThrough(context, names.map((name) => `attribute @s ${name} get`), inFile, () => ({ health: player.health, ...player.inventory }), hit)
})

test("entity: a cow keeps its attributes through restarts", { timeout: 60_000 }, async (context) => {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 3, y: -1 })
  await scene.spawn("cow", "0.5 0 0.5", "{NoAI:1b,UUID:[I;7,7,7,1]}")
  const cow = "@e[type=cow,limit=1]"
  for (const command of [`attribute ${cow} max_health base set 20`, `attribute ${cow} max_health modifier add test:more 0.5 add_multiplied_base`]) await player.command(command)
  await step(3)
  await goThrough(context, [`attribute ${cow} max_health get`, `attribute ${cow} max_health base get`], (world) => {
    const chunks = [-1, 0].flatMap((x) => [-1, 0].map((z) => world.chunk(x, z, "entities")))
    return kept(chunks.flatMap((chunk) => (chunk ? get(chunk, "Entities", "list") : [])).find((entity): entity is Compound => nameOf(entity) === "minecraft:cow")!)
  })
})
