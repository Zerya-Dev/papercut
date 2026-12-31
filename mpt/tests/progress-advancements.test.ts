import { test, type Player } from "mpt"

const news = (player: Player, from = 0) => player.saw("advancements").slice(from)
const two = { players: ["Alice", "Bob"] as const }

test("advancements: a new player is told nothing, who comes back is told what they have", async ({ player, step, check }) => {
  await step(5)
  check("new", news(player))
  await player.command("give @s crafting_table")
  await step(3)
  check("earned", news(player))
  const before = news(player).length
  await player.leave()
  await step(3)
  await player.join()
  await step(3)
  check("back", news(player, before))
})

test("advancements: the message of a new one and who reads it", two, async ({ players: { Alice, Bob }, step, check }) => {
  await Alice.command("gamerule show_advancement_messages true")
  await step(3)
  await Alice.command("give Alice stone_pickaxe")
  await step(3)
  check("Alice reads", Alice.messageKeys())
  check("Bob reads", Bob.messageKeys())
  check("Alice is told", news(Alice))
  check("Bob is told", news(Bob))
})

test("advancements: the game rule silences the message, not the advancement", two, async ({ players: { Alice, Bob }, step, check }) => {
  await step(3)
  await Alice.command("give Alice stone_pickaxe")
  await step(3)
  check("Alice reads", Alice.messageKeys())
  check("Bob reads", Bob.messageKeys())
  check("Alice is told", news(Alice))
})

test("advancements: what a tab shows grows with what is done in it", async ({ player, step, check }) => {
  for (const item of ["crafting_table", "cobblestone", "stone_pickaxe", "iron_ingot"]) {
    const before = news(player).length
    await player.command(`give @s ${item}`)
    await step(2)
    check(item, news(player, before))
  }
})

test("advancements: one done far from the root shows the way to it", async ({ player, step, check }) => {
  await player.command("give @s iron_ingot")
  await step(3)
  check("iron", news(player))
  const before = news(player).length
  await player.command("give @s crafting_table")
  await step(3)
  check("then the root", news(player, before))
})

test("advancements: a hidden one appears when it is done", async ({ player, step, check }) => {
  await player.command("give @s sniffer_egg")
  await step(3)
  check("egg", news(player))
})

test("advancements: a challenge and a goal say so, and a challenge pays", async ({ player, step, check }) => {
  await player.command("gamerule show_advancement_messages true")
  await player.command("gamemode survival")
  await step(3)
  await player.command("give @s netherite_hoe")
  await step(3)
  check("challenge", { news: news(player), chat: player.messageKeys(), experience: player.saw("experience") })
  const before = news(player).length
  await player.command("give @s elytra")
  await step(3)
  check("goal", { news: news(player, before), chat: player.messageKeys(), experience: player.saw("experience") })
})

test("advancements: several at once, in one tick", async ({ player, step, check }) => {
  await player.command("gamerule show_advancement_messages true")
  await step(3)
  await player.command("give @s iron_pickaxe")
  await player.command("give @s iron_chestplate")
  await player.command("give @s lava_bucket")
  await step(3)
  check("news", news(player))
  check("chat", player.messageKeys())
})

test("advancements: what is taken back the next moment stays done", async ({ player, step, check }) => {
  await player.command("give @s crafting_table")
  await player.command("clear @s")
  await step(3)
  check("given and cleared", news(player))
  const before = news(player).length
  await player.command("give @s crafting_table")
  await step(3)
  check("given again", news(player, before))
})

test("advancements: eating counts towards a long one", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.give("golden_apple", 2, { slot: "hotbar.0" })
  await player.give("enchanted_golden_apple", 1, { slot: "hotbar.1" })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await step(3)
  check("before", news(player))
  await player.useAhead(4)
  await step(36)
  check("first apple", news(player))
  const one = news(player).length
  await player.useAhead(4)
  await step(36)
  check("the same food again", news(player, one))
  const two = news(player).length
  await player.leave()
  await step(3)
  await player.join()
  await step(3)
  check("after coming back", news(player, two))
  const three = news(player).length
  await player.select(1)
  await player.useAhead(4)
  await step(36)
  check("another food", news(player, three))
})

test("advancements: /reload tells everything again", async ({ player, step, check }) => {
  await player.command("give @s cobblestone")
  await step(3)
  await player.openAdvancements("minecraft:story/root")
  await step(3)
  const before = news(player).length
  await player.command("reload")
  await step(40)
  check("after the reload", news(player, before))
  await player.openAdvancements("minecraft:story/root")
  await step(3)
  check("tabs", player.saw("advancement-tab"))
})

test("advancements: /reload with nothing done tells nothing", async ({ player, step, check }) => {
  await player.command("reload")
  await step(40)
  check("news", news(player))
})

test("advancements: which tab the server chooses", async ({ player, step, check }) => {
  for (const tab of ["story/root", "story/root", "story/mine_stone", "nether/root", "nether/root", "no_such/thing", "recipes/root", "end/root"]) {
    const before = player.saw("advancement-tab").length
    await player.openAdvancements(`minecraft:${tab}`)
    await step(2)
    check(tab, player.saw("advancement-tab").slice(before))
  }
})

test("advancements: going to another dimension", { dimensions: true }, async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 3 })
  await player.command("gamerule show_advancement_messages true")
  for (const dimension of ["the_nether", "overworld", "the_end"]) await player.command(`execute in ${dimension} run forceload add 0 0`)
  await step(20)
  for (const dimension of ["the_nether", "overworld", "the_end", "overworld"]) {
    const before = news(player).length
    await player.command(`execute in ${dimension} run tp @s 1.5 65 1.5`)
    await step(5)
    check(dimension, news(player, before))
  }
  check("chat", player.messageKeys())
})

test("advancements: everything at once, with where each stands", async ({ player, step, check }) => {
  await step(3)
  const joined = news(player).length
  await player.command("advancement grant @s everything")
  await step(3)
  const [told, ...rest] = news(player, joined)
  check("how", { reset: told?.reset, toast: told?.toast, rest: rest.length, removed: told?.removed })
  check("added", told?.added)
  check("progress", Object.keys(told?.progress ?? {}))
  const before = news(player).length
  await player.command("advancement revoke @s everything")
  await step(3)
  check("revoked", news(player, before))
})

test("advancements: /advancement grants and takes back one", async ({ player, step, check }) => {
  await player.command("gamerule show_advancement_messages true")
  await step(3)
  await player.command("advancement grant @s only minecraft:story/mine_stone")
  await step(3)
  check("granted", news(player))
  const before = news(player).length
  await player.command("advancement revoke @s only minecraft:story/mine_stone")
  await step(3)
  check("revoked", news(player, before))
  check("chat", player.messageKeys())
})

test("advancements: one criterion of an unseen one is kept until it shows", async ({ player, step, check }) => {
  await step(3)
  const before = news(player).length
  await player.command("advancement grant @s only minecraft:adventure/kill_all_mobs minecraft:blaze")
  await player.command("advancement grant @s only minecraft:adventure/kill_all_mobs minecraft:bogged")
  await step(3)
  check("unseen", news(player, before))
  await player.leave()
  await step(3)
  await player.join()
  await step(3)
  check("after coming back", news(player, before))
  const back = news(player).length
  await player.command("advancement grant @s only minecraft:adventure/root")
  await step(3)
  check("shows", news(player, back))
})

test("advancements: from, through and until along a line", async ({ player, step, check }) => {
  await step(3)
  for (const command of ["grant @s until minecraft:story/smelt_iron", "revoke @s from minecraft:story/mine_stone", "grant @s through minecraft:story/lava_bucket"]) {
    const before = news(player).length
    await player.command(`advancement ${command}`)
    await step(3)
    check(command, news(player, before))
  }
})

test("advancements: a spectator earns what comes into their inventory", async ({ player, step, check }) => {
  await player.command("gamemode spectator")
  await step(3)
  const before = news(player).length
  await player.command("give @s cobblestone")
  await step(3)
  check("news", news(player, before))
})
