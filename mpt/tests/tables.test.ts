import { test } from "mpt"
import { answers } from "./data/answers.ts"
import { before, fill, opens } from "./data/windows.ts"

type Stack = readonly [item: string, count?: number]

const GRINDSTONE: Record<string, readonly [Stack, Stack?]> = {
  "one with levels": [["iron_sword[damage=20,enchantments={sharpness:3,vanishing_curse:1},custom_name=A,repair_cost=7]"]],
  "one without": [["iron_sword[damage=20]"]],
  "a book": [["enchanted_book[stored_enchantments={sharpness:3}]"]],
  "a cursed book": [["enchanted_book[stored_enchantments={sharpness:3,binding_curse:1}]"]],
  "two swords": [["iron_sword[damage=200,custom_name=A]"], ["iron_sword[damage=100,enchantments={sharpness:3,vanishing_curse:1}]"]],
  "two kinds": [["iron_sword[damage=200]"], ["golden_sword[damage=10]"]],
  "two whole ones": [["iron_sword"], ["iron_sword"]],
}

test("grindstone: results", async (context) => {
  const { player, step, check } = context
  await before(context, "grindstone[facing=west,face=floor]")
  await opens(context)
  const window = player.window()!
  const results: Record<string, string> = {}
  for (const [name, [first, second]] of Object.entries(GRINDSTONE)) {
    for (const slot of [0, 1]) if (window.items[slot]) await window.click(slot, { button: 1, input: "throw" })
    await fill(player, { "hotbar.0": first, "hotbar.1": second ?? ["air"] })
    await step()
    await window.click("hotbar.0", { input: "quick_move" })
    if (second) await window.click("hotbar.1", { input: "quick_move" })
    await step()
    results[name] = window.items[2] ?? "nothing"
  }
  check("results", results)
  await window.click(2)
  await step()
  check("taken", { window: window.items, player: player.inventory })
  await player.command("kill @e[type=item]")
})

test("grindstone: experience", async (context) => {
  const { player, step, check } = context
  await before(context, "grindstone[facing=west,face=floor]", { "hotbar.0": ["iron_sword[enchantments={sharpness:3}]"] })
  await opens(context)
  const window = player.window()!
  await window.click("hotbar.0", { input: "quick_move" })
  await step()
  await window.click(2)
  await step()
  const points = player.entities("experience_orb").length
  check("orbs", points > 0)
  await player.command("kill @e[type=experience_orb]")
})

/** The first level of Sharpness is worth 1 point, so there is no chance in it. */
const WORTH_ONE = {
  "a sword": "iron_sword[enchantments={sharpness:1}]",
  "a sword with a curse": "iron_sword[enchantments={sharpness:1,vanishing_curse:1}]",
  "a book": "enchanted_book[stored_enchantments={sharpness:1}]",
  "only a curse": "iron_sword[damage=20,enchantments={vanishing_curse:1}]",
}

for (const [name, item] of Object.entries(WORTH_ONE)) {
  test(`grindstone: experience of one point (${name})`, async (context) => {
    const { player, step, check } = context
    await before(context, "grindstone[facing=west,face=floor]", { "hotbar.0": [item] })
    await opens(context)
    const window = player.window()!
    await window.click("hotbar.0", { input: "quick_move" })
    await step()
    await window.click(2)
    await step(40)
    check("points", await answers(context, ["experience query @s points"], true))
  })
}

const SMITHING: Record<string, readonly [string, string, string]> = {
  "netherite": ["netherite_upgrade_smithing_template", "diamond_sword[damage=5,enchantments={sharpness:3},custom_name=A]", "netherite_ingot"],
  "a trim": ["coast_armor_trim_smithing_template", "iron_chestplate[damage=5]", "gold_ingot"],
  "the same trim again": ["coast_armor_trim_smithing_template", "iron_chestplate[trim={pattern:coast,material:gold}]", "gold_ingot"],
  "another trim": ["coast_armor_trim_smithing_template", "iron_chestplate[trim={pattern:dune,material:gold}]", "gold_ingot"],
  "iron to netherite": ["netherite_upgrade_smithing_template", "iron_chestplate", "netherite_ingot"],
}

for (const [name, items] of Object.entries(SMITHING)) {
  test(`smithing: ${name}`, async (context) => {
    const { player, step, check } = context
    await before(context, "smithing_table", Object.fromEntries(items.map((item, slot) => [`hotbar.${slot}`, [item]])))
    await opens(context)
    const window = player.window()!
    for (const slot of [0, 1, 2]) await window.click(`hotbar.${slot}`, { input: "quick_move" })
    await step()
    check("laid", { items: window.items, values: window.values() })
    await window.click(3)
    await step()
    check("taken", { items: window.items, player: player.inventory })
  })
}
