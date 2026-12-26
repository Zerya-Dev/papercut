import { test, type Context, type Player } from "mpt"
import { answers } from "./data/answers.ts"

type Input = "pickup" | "quick_move" | "swap" | "clone" | "throw"

const RESULT = 0
const COLORS = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan", "purple", "blue", "brown", "green", "red", "black"]

async function survivor({ scene, player }: Context): Promise<void> {
  await scene.floor("stone", { size: 17 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
}

/** How many of each thing lie around, because equal ones join after a while. */
function lying(player: Player): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const { equipment } of player.entities("item")) {
    const [, item, count] = /^(.*) (\d+)$/.exec(equipment.item!)!
    counts[item!] = (counts[item!] ?? 0) + Number(count)
  }
  return counts
}

/** Puts things into the small field, line by line. */
async function lay({ player, step }: Context, ...items: string[]): Promise<void> {
  for (const [place, item] of items.entries()) await player.command(`item replace entity @s player.crafting.${place} with ${item}`)
  await step()
}

test("crafting: the small field", async (context) => {
  const { player, step, check } = context
  await survivor(context)
  await player.command("item replace entity @s hotbar.0 with oak_log 3")
  await player.command("item replace entity @s hotbar.8 with oak_planks 9")
  await step()
  const after: Record<string, unknown> = {}
  const click = async (slot: number | string, button = 0, input: Input = "pickup"): Promise<void> => {
    await player.act({ kind: "click", window: "inventory", slot: String(slot), button, input })
    await step()
    after[`${Object.keys(after).length + 1}: ${input} ${button} on ${slot}`] = JSON.stringify(player.inventory)
  }
  await click("hotbar.0")
  await click(1)
  await click(RESULT)
  await click(RESULT, 0, "quick_move")
  await click("hotbar.1")
  await click("hotbar.8")
  for (const slot of [1, 2, 3, 4]) await click(slot, 1)
  await click("hotbar.8")
  await click(RESULT, 0, "quick_move")
  await click("hotbar.8")
  await click(3)
  await player.act({ kind: "close", window: "inventory" })
  await step(2)
  check("after each", after)
  check("closed", player.inventory)
})

test("crafting: each way to take a result", async (context) => {
  const { player, step, check } = context
  await survivor(context)
  const after: Record<string, unknown> = {}
  const ways: [button: number, input: Input][] = [[1, "pickup"], [2, "pickup"], [3, "swap"], [4, "swap"], [40, "swap"], [0, "throw"], [1, "throw"], [2, "clone"]]
  for (const [button, input] of ways) {
    await player.command("clear @s")
    await player.command("item replace entity @s hotbar.4 with dirt 5")
    await lay(context, "oak_log 3")
    await player.act({ kind: "click", window: "inventory", slot: String(RESULT), button, input })
    await step()
    after[`${input} ${button}`] = player.inventory
  }
  check("after each", after)
  check("dropped", lying(player))
})

test("crafting: the colors of dyes", async (context) => {
  const { player, step, check } = context
  await survivor(context)
  const made: Record<string, unknown> = {}
  for (const color of COLORS) {
    await lay(context, "leather_helmet", `${color}_dye`)
    const cloth = player.inventory["player.crafting.result"]
    await lay(context, "gunpowder")
    made[color] = [cloth, player.inventory["player.crafting.result"]]
  }
  await lay(context, "firework_star[firework_explosion={shape:star,colors:[I;255]}]", "red_dye", "lime_dye")
  made.fading = player.inventory["player.crafting.result"]
  await step()
  check("results", made)
})

test("crafting: who dies loses the field when he comes back", { players: ["Alice", "Bob"] }, async ({ scene, players: { Alice, Bob }, step, check }) => {
  await scene.floor("stone", { size: 19 })
  await Bob.command("gamerule respawn_radius 0")
  await Bob.moveTo("6.5 1 6.5")
  await Alice.command("gamemode survival")
  await Alice.moveTo("4.5 1 0.5", { ground: true })
  for (const [place, item] of [["hotbar.4", "dirt 5"], ["player.cursor", "stone 7"], ["player.crafting.0", "oak_log 3"]]) await Alice.command(`item replace entity @s ${place} with ${item}`)
  await step()
  await Bob.command("kill Alice")
  await step(2)
  check("dead", { has: Alice.inventory, lying: lying(Bob) })
  await Alice.respawn()
  await step(3)
  check("back", { has: Alice.inventory, lying: lying(Bob) })
})

/** What a player learned and forgot, in an order of its own because vanilla has none. */
const book = (player: Player): string[] =>
  player.saw("recipe").map(({ tick, change, item, ...more }) => `${tick} ${change} ${item}${"announced" in more && more.announced ? ", announced" : ""}`).sort()

test("recipes: the command", async (context) => {
  const { player, step, check } = context
  await player.command("recipe take @s *")
  await step()
  check("answers", await answers(context, [
    "recipe give @s stick", "recipe give @s stick", "recipe give @a torch", "recipe take @s stick", "recipe take @s stick", "recipe give @s nothing", "recipe give @s repair_item",
    "recipe give @s firework_rocket", "recipe give @s red_bundle", "recipe give @s iron_ingot_from_smelting_raw_iron", "recipe take @s *", "recipe take @s *",
  ]))
  check("the book", book(player).filter((line) => !line.startsWith("1 ")))
})

test("recipes: learned from things and making", async (context) => {
  const { player, step, check } = context
  await survivor(context)
  await player.command("recipe take @s *")
  await step()
  const learned: Record<string, string[]> = {}
  let known = book(player).length
  const look = async (name: string): Promise<void> => {
    await step(2)
    const now = player.saw("recipe").map(({ change, item }) => `${change} ${item}`)
    learned[name] = now.slice(known).sort()
    known = now.length
  }
  await player.command("item replace entity @s hotbar.0 with cobblestone")
  await look("cobblestone")
  await player.command("item replace entity @s hotbar.0 with string")
  await look("string")
  await player.command("recipe take @s *")
  await lay(context, "oak_log")
  await look("a log in the field")
  await player.command("recipe take @s *")
  await player.act({ kind: "click", window: "inventory", slot: String(RESULT), button: 0, input: "pickup" })
  await look("making")
  check("learned", learned)
})

test("recipes: limited to known ones", async (context) => {
  const { player, step, check } = context
  await survivor(context)
  const made: Record<string, string> = {}
  const look = async (name: string): Promise<void> => {
    await step()
    made[name] = player.inventory["player.crafting.result"] ?? "nothing"
  }
  const click = (slot: number): Promise<void> => player.act({ kind: "click", window: "inventory", slot: String(slot), button: 0, input: "pickup" })
  await player.command("gamerule limited_crafting true")
  await lay(context, "oak_log 5")
  await player.command("recipe take @s *")
  await click(1)
  await click(1)
  await look("not known")
  await player.command("recipe give @s oak_planks")
  await look("learned")
  await click(1)
  await click(1)
  await look("one more change")
  await player.command("recipe take @s oak_planks")
  await look("forgotten")
  await click(RESULT)
  await look("clicked")
  await player.command("gamerule limited_crafting false")
  check("the result", made)
  check("at the end", player.inventory)
})

test("recipes: laid out from the book", async (context) => {
  const { player, step, check } = context
  await survivor(context)
  await player.command("recipe take @s *")
  for (const recipe of ["stick", "torch", "oak_boat"]) await player.command(`recipe give @s ${recipe}`)
  for (const [place, item] of [["hotbar.0", "oak_planks 7"], ["hotbar.1", "coal 5"], ["hotbar.2", "dirt 3"]]) await player.command(`item replace entity @s ${place} with ${item}`)
  await step()
  const after: Record<string, unknown> = {}
  const place = async (name: string, item: string, all = false): Promise<void> => {
    await player.act({ kind: "recipe", window: "inventory", item, all })
    await step()
    after[name] = { has: player.inventory, ghosts: player.saw("recipe").filter(({ change }) => change === "ghost").length }
  }
  await place("sticks", "stick")
  await place("again", "stick")
  await place("too large", "oak_boat")
  await player.command("item replace entity @s hotbar.3 with stick 2")
  await place("torches instead", "torch")
  await place("as many torches as possible", "torch", true)
  await place("once more", "torch", true)
  await player.command("item replace entity @s inventory.4 with birch_planks 64")
  await place("as many sticks as possible", "stick", true)
  await player.command("clear @s")
  await place("without wood", "stick")
  check("after each", after)
})

/** Clicks on the recipe for sticks with these things in the bag and the field. Places of the bag that are not named are full of dirt. */
async function sticks(context: Context, bag: string[], field: string[], { all = false, mode = "survival" } = {}): Promise<unknown> {
  const { player, step } = context
  await player.command("clear @s")
  await player.command("kill @e[type=item]")
  for (let slot = 0; slot < 36; slot++) {
    const thing = bag[slot] ?? "dirt 64"
    if (thing !== "") await player.command(`item replace entity @s ${slot < 9 ? `hotbar.${slot}` : `inventory.${slot - 9}`} with ${thing}`)
  }
  await lay(context, ...field)
  await player.command(`gamemode ${mode}`)
  const ghosts = () => player.saw("recipe").filter(({ change }) => change === "ghost").length
  const before = ghosts()
  await player.act({ kind: "recipe", window: "inventory", item: "stick", all })
  await step()
  await player.command("gamemode survival")
  const has = Object.fromEntries(Object.entries(player.inventory).filter(([, item]) => !item!.startsWith("dirt")))
  return { has, fell: lying(player), ghosts: ghosts() - before }
}

test("recipes: laid out with little room", async (context) => {
  const { player, check } = context
  await survivor(context)
  await player.command("recipe take @s *")
  for (const recipe of ["stick", "crafting_table"]) await player.command(`recipe give @s ${recipe}`)
  const after: Record<string, unknown> = {}
  const place = async (name: string, ...how: [string[], string[], { all?: boolean, mode?: string }?]) => { after[name] = await sticks(context, ...how) }
  await place("no room for the field", ["oak_planks 7"], ["oak_log 3"])
  await place("no room, but the planks leave some", ["oak_planks 2"], ["oak_log 3"])
  await place("room for one of two things", ["oak_planks 7", ""], ["oak_log 3", "stone 2"])
  await place("room for a part of a stack", ["oak_planks 7", "oak_log 60"], ["oak_log 10"])
  await place("no room, but too little for it as well", [], ["oak_log 3"])
  await place("once more", ["oak_planks 7"], ["oak_planks", "air", "oak_planks"])
  await place("all, with no room for a rest", ["oak_planks 64", "oak_planks 60"], ["oak_planks 5", "air", "oak_planks 5"], { all: true })
  await place("no room in creative mode", ["oak_planks 7"], ["oak_log 3"], { mode: "creative" })
  await place("as a spectator", ["oak_planks 7", ""], [], { mode: "spectator" })
  check("after each", after)
})

test("recipes: which things have room in the bag", async (context) => {
  const { player, check } = context
  await survivor(context)
  await player.command("recipe give @s stick")
  const after: Record<string, unknown> = {}
  const place = async (name: string, ...how: [string[], string[]]) => { after[name] = await sticks(context, ...how) }
  await place("two small stacks of one kind", ["oak_planks 7", ""], ["oak_log 3", "oak_log 3"])
  await place("two large stacks of one kind", ["oak_planks 7", ""], ["oak_log 40", "oak_log 40"])
  await place("only full stacks of that kind", ["oak_planks 7", "oak_log 64"], ["oak_log 3"])
  await place("two swords", ["oak_planks 7", ""], ["iron_sword", "iron_sword"])
  await place("one that joins and one that does not", ["oak_planks 7", "oak_log 60", ""], ["oak_log 40", "stone 2"])
  await place("one that joins a little, and more of it", ["oak_planks 7", "oak_log 60"], ["oak_log 40", "oak_log 3", "oak_log 2"])
  await place("one that joins, before another one", ["oak_planks 7", "oak_log 60"], ["oak_log 3", "stone 2"])
  check("after each", after)
})

test("recipes: what is laid out", async (context) => {
  const { player, step, check } = context
  await survivor(context)
  await player.command("recipe take @s *")
  for (const recipe of ["stick", "bow", "warped_fungus_on_a_stick", "iron_shovel", "bread", "hopper"]) await player.command(`recipe give @s ${recipe}`)
  const after: Record<string, unknown> = {}
  const place = async (name: string, item: string, bag: string[], field: string[] = [], all = false): Promise<void> => {
    await player.command("clear @s")
    for (const [slot, thing] of bag.entries()) await player.command(`item replace entity @s hotbar.${slot} with ${thing}`)
    await lay(context, ...field)
    await player.act({ kind: "recipe", window: "inventory", item, all })
    await step()
    after[name] = player.inventory
  }
  await place("no named planks", "stick", ["oak_planks[custom_name=A] 7", "birch_planks 3"])
  await place("no worn rod", "warped_fungus_on_a_stick", ["fishing_rod[damage=3]", "warped_fungus"])
  await place("a rod", "warped_fungus_on_a_stick", ["fishing_rod[damage=3]", "fishing_rod", "warped_fungus"])
  await place("at most a stack", "stick", ["oak_planks 64", "oak_planks 64", "oak_planks 64"], [], true)
  await place("at most as many as the smaller stack holds", "warped_fungus_on_a_stick", ["fishing_rod", "fishing_rod", "warped_fungus 5"], [], true)
  await place("the rest goes back", "stick", ["oak_planks 9"], ["dirt 3", "stone 2"])
  await place("beside planks of another kind", "stick", ["oak_planks 9"], ["birch_planks 2", "air", "birch_planks 2"])
  await place("for the large field only", "bow", ["stick 9", "string 9"])
  await place("three rows", "iron_shovel", ["iron_ingot 9", "stick 9"])
  await place("three columns", "bread", ["wheat 9"])
  await place("all of what is too large", "hopper", ["iron_ingot 20", "chest 4"], [], true)
  check("after each", after)
})
