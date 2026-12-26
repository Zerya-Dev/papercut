import { test, type Context, type Player } from "mpt"
import { answers } from "./data/answers.ts"
import { AT, FULL_BAG, POS, WEST, before, clicked, dropped, fill, opens, seen, sounds, type Click, type Items } from "./data/windows.ts"

const players = ["Alice", "Bob"] as const

test("window: which one a block opens", async (context) => {
  await before(context, "stone")
  const blocks = [
    "chest", "trapped_chest", "copper_chest", "ender_chest", "barrel", "shulker_box", "red_shulker_box", "dispenser", "dropper", "hopper", "crafter", "furnace", "smoker", "blast_furnace",
    "brewing_stand", "crafting_table", "anvil", "beacon", "enchanting_table", "grindstone", "loom", "smithing_table", "stonecutter", "cartography_table", "fletching_table",
  ]
  const opened: Record<string, string> = {}
  for (const block of blocks) {
    await context.player.command(`setblock ${AT} ${block}`)
    await context.step()
    opened[block] = `${await opens(context)}, values ${context.player.window()?.values().join(" ")}`
    await context.player.window()?.close()
    await context.step()
  }
  context.check("opened", opened)
})

const CLICKS: Record<string, [Items, readonly Click[]]> = {
  "left and right": [
    { "container.0": ["stone", 11], "container.1": ["dirt", 5], "container.2": ["stone", 60] },
    [[0, 1], [3, 1], [3], [0], [2], [1], [9], [-1], [63], [64], [9, 2]],
  ],
  "shift, out of the chest": [
    { "container.0": ["stone", 64], "container.1": ["dirt", 7], "container.2": ["iron_sword"], "inventory.4": ["stone", 30], "hotbar.1": ["stone", 60] },
    [[0, 0, "quick_move"], [1, 1, "quick_move"], [2, 0, "quick_move"], [2, 0, "quick_move"]],
  ],
  "shift, into the chest": [
    { "container.1": ["stone", 10], "container.3": ["stone", 63], "hotbar.0": ["stone", 60], "inventory.5": ["dirt", 7], "weapon.offhand": ["bread", 2] },
    [["hotbar.0", 0, "quick_move"], ["inventory.5", 0, "quick_move"], ["hotbar.0", 0, "quick_move"]],
  ],
  "number keys": [
    { "container.0": ["stone", 11], "container.1": ["dirt", 5], "hotbar.0": ["apple", 3], "weapon.offhand": ["bread", 2] },
    [[0, 0, "swap"], [0, 8, "swap"], [1, 40, "swap"], [1, 9, "swap"], [2, 40, "swap"], ["inventory.0", 0, "swap"]],
  ],
  "middle, in survival": [{ "container.0": ["stone", 11] }, [[0, 2, "clone"]]],
}

for (const [name, [items, clicks]] of Object.entries(CLICKS)) {
  test(`window: clicks in a chest (${name})`, async (context) => {
    await before(context, "chest[facing=west]", items)
    await opens(context)
    context.check("after each", await clicked(context, context.player.window()!, clicks))
    context.check("in the chest", await answers(context, [`data get block ${AT} Items`]))
  })
}

for (const [name, full] of [["from the chest", "inventory"], ["into the chest", "container"]] as const) {
  test(`window: shift-click where almost nothing fits (${name})`, async (context) => {
    const { player, step } = context
    await before(context, "chest[facing=west]")
    if (full === "inventory") await fill(player, { ...FULL_BAG, "container.0": ["stone", 64], "container.1": ["dirt", 7], "hotbar.3": ["stone", 60] })
    else {
      await player.command(`item fill block ${AT} container.* with stone 63`)
      await fill(player, { "hotbar.0": ["stone", 64], "hotbar.1": ["dirt", 7] })
    }
    await step()
    await opens(context)
    const [first, second] = full === "inventory" ? [0, 1] : ["hotbar.0", "hotbar.1"]
    context.check("after each", await clicked(context, player.window()!, [[first, 0, "quick_move"], [second, 0, "quick_move"]]))
  })
}

test("window: throwing out of a chest", async (context) => {
  const { player, step, check } = context
  await before(context, "chest[facing=west]", { "container.0": ["bread", 9], "container.1": ["stone", 5] })
  await opens(context)
  const window = player.window()!
  const steps: Record<string, unknown> = {}
  for (const [name, ...click] of [["one", 0, 0, "throw"], ["all", 0, 1, "throw"], ["nothing there", 0, 1, "throw"], ["taken", 1], ["one of the pointer", "outside", 1], ["the rest", "outside", 0]] as const) {
    const [slot, button = 0, input = "pickup"] = click
    await window.click(slot, { button, input })
    await step(2)
    steps[name] = { items: window.items, pointer: player.inventory["player.cursor"] ?? "nothing", dropped: dropped(player) }
    await player.command("kill @e[type=item]")
    await step(2)
  }
  check("after each", steps)
})

test("window: two players in one chest", { players }, async (context) => {
  const { players: { Alice, Bob }, step, check } = context
  await before({ ...context, player: Alice }, "chest[facing=west]", { "container.0": ["stone", 11], "container.1": ["dirt", 5] })
  await Bob.command("gamemode survival")
  await Bob.moveTo("0.5 1 1.5", { ground: true })
  await Alice.use(POS, WEST)
  await step()
  await Bob.use(POS, WEST)
  await step()
  const windows = { Alice: Alice.window()!, Bob: Bob.window()! }
  const after: Record<string, string> = {}
  const look = (name: string): void => {
    after[name] = JSON.stringify({ chest: windows.Alice.items, theSame: JSON.stringify(windows.Alice.items) === JSON.stringify(windows.Bob.items), Alice: Alice.inventory, Bob: Bob.inventory })
  }
  look("open")
  for (const [name, slot, button] of [["both take the same stack", 0, 0], ["both click an empty slot", 5, 0], ["both take half", 1, 1]] as const) {
    await windows.Alice.click(slot, { button })
    await windows.Bob.click(slot, { button })
    await step()
    look(name)
  }
  await Alice.command(`item replace block ${AT} container.8 with diamond 3`)
  await step()
  look("/item puts something in")
  await windows.Alice.close()
  await step()
  check("after each", after)
  check("the lid", sounds(Bob))
  await windows.Bob.close()
  await step()
  check("the lid at the end", sounds(Bob))
})

test("window: a trapped chest counts who looks into it", { players }, async (context) => {
  const { players: { Alice, Bob }, step, check } = context
  await before({ ...context, player: Alice }, "trapped_chest[facing=west]", {}, { "3 1 0": "redstone_wire[east=side,west=side]" })
  await Bob.command("gamemode survival")
  await Bob.moveTo("0.5 1 1.5", { ground: true })
  const power: string[] = []
  const look = async (action: Promise<void>): Promise<void> => {
    await action
    await step(2)
    power.push(/power=\d+/.exec(Alice.block("3 1 0"))![0])
  }
  await look(Alice.use(POS, WEST))
  await look(Bob.use(POS, WEST))
  await look(Alice.window()!.close())
  await look(Bob.command(`setblock ${AT} air`))
  check("power", power)
  check("still open", Bob.window())
})

const LEFT = "2 1 -1"
const PAIR = { block: "chest[facing=west,type=left]", more: { [LEFT]: "chest[facing=west,type=right]" } }

test("window: a double chest", async (context) => {
  const { player, step, check } = context
  await before(context, PAIR.block, { "container.0": ["stone", 5] }, PAIR.more)
  await player.command("item replace block 3 65 0 container.0 with dirt 5")
  await step()
  const opened: string[] = []
  const look = async (pos: string): Promise<void> => {
    opened.push(`${await opens(context, pos)} ${JSON.stringify(player.window()?.items)}`)
  }
  await look(POS)
  await player.window()!.click(27)
  await player.window()!.click(53)
  await player.window()!.close()
  await look(LEFT)
  await player.window()!.close()
  await player.command(`data merge block ${AT} {CustomName:Second}`)
  await look(LEFT)
  await player.window()!.close()
  await player.command("data merge block 3 65 0 {CustomName:First}")
  await look(POS)
  await player.window()!.close()
  await player.command("data merge block 3 65 0 {lock:{items:stick}}")
  await step()
  await look(POS)
  await player.command("item replace entity @s weapon.mainhand with stick")
  await look(POS)
  await player.command("setblock 3 65 0 air")
  await step(2)
  opened.push(player.window() ? "still open" : "closed")
  await look(POS)
  check("opened", opened)
})

for (const [name, block, more] of [
  ["chest", "chest[facing=west]", {}], ["double chest", PAIR.block, PAIR.more], ["ender chest", "ender_chest[facing=west]", {}],
  ["barrel", "barrel[facing=west]", {}], ["shulker box", "shulker_box[facing=up]", {}],
] as const) {
  test(`window: something above (${name})`, async (context) => {
    const { player, step, check } = context
    await before(context, block, {}, more)
    const opened: Record<string, string> = {}
    for (const above of ["stone", "glass", "smooth_stone_slab[type=bottom]", "smooth_stone_slab[type=top]", "torch", "chest", "observer"]) {
      await player.command(`setblock 3 66 ${name === "double chest" ? 0 : 1} ${above}`)
      await step()
      opened[above] = await opens(context)
      await player.window()?.close()
      await step(12)
    }
    check("opened", opened)
  })
}

const GOES: Record<string, (player: Player, step: Context["step"]) => Promise<void>> = {
  "the block vanishes": (player) => player.command(`setblock ${AT} air`),
  "another block": (player) => player.command(`setblock ${AT} barrel`),
  "the chest turns": (player) => player.command(`setblock ${AT} chest[facing=east]`),
  "8 blocks away": (player) => player.moveTo("-6 1 0.5", { ground: true }),
  "8.5 blocks away": async (player, step) => {
    await player.moveTo("-6 1 0.5", { ground: true })
    await step()
    await player.moveTo("-6.5 1 0.5", { ground: true })
  },
  "hurt": (player) => player.command("damage @s 2"),
}

for (const [name, change] of Object.entries(GOES)) {
  test(`window: open while something happens (${name})`, async (context) => {
    const { player, step, check } = context
    await before(context, "chest[facing=west]", { "container.0": ["stone", 11] })
    await opens(context)
    const window = player.window()!
    await window.click(0)
    await step()
    await change(player, step)
    await step(2)
    check("after it", seen(player, window))
    check("sounds", sounds(player))
  })
}

for (const [name, keep] of [["things fall out", false], ["things are kept", true]] as const) {
  test(`window: open at death (${name})`, { players }, async (context) => {
    const { players: { Alice, Bob }, step, check } = context
    await before({ ...context, player: Alice }, "chest[facing=west]", { "container.0": ["stone", 11], "container.1": ["bread", 2], "hotbar.4": ["dirt", 7] })
    await Bob.moveTo("4.5 1 4.5")
    await Alice.command(`gamerule keep_inventory ${keep}`)
    await opens({ ...context, player: Alice })
    await Alice.window()!.click(0)
    await step()
    await Bob.command("kill Alice")
    await step(2)
    check("dead", { drops: dropped(Bob), open: Alice.window() !== null })
    await Alice.respawn()
    await step(2)
    check("back", { drops: dropped(Bob), open: Alice.window() !== null, player: Alice.inventory })
    check("the lid", sounds(Bob))
    await Bob.command("gamerule keep_inventory false")
  })
}

test("window: a full bag when it closes", async (context) => {
  const { player, step, check } = context
  await before(context, "chest[facing=west]", { "container.0": ["stone", 11], ...FULL_BAG })
  await fill(player, { "hotbar.3": ["stone", 60] })
  await opens(context)
  const window = player.window()!
  await window.click(0)
  await step()
  await window.close()
  await step(2)
  check("the bag", Object.entries(player.inventory).filter(([, item]) => !item.startsWith("stick")))
  check("dropped", dropped(player))
})

test("window: a spectator looks into a chest", async (context) => {
  const { player, step, check } = context
  await before(context, "chest[facing=west]", { "container.0": ["stone", 11] })
  await player.command("gamemode spectator")
  await step()
  check("opened", await opens(context))
  const window = player.window()!
  check("after each", await clicked(context, window, [[0], [0, 0, "quick_move"], [0, 0, "throw"]]))
  check("the lid", sounds(player))
})

test("window: a shulker box takes no shulker box", async (context) => {
  await before(context, "shulker_box[facing=up]", { "hotbar.0": ["red_shulker_box"], "hotbar.1": ["bundle"], "hotbar.2": ["chest", 3] })
  await opens(context)
  context.check("after each", await clicked(context, context.player.window()!, [
    ["hotbar.0", 0, "quick_move"], [0, 0, "swap"], ["hotbar.0"], [0], ["hotbar.0"], ["hotbar.1", 0, "quick_move"], ["hotbar.2", 0, "quick_move"],
  ]))
})

test("window: everybody has their own ender chest", { players }, async (context) => {
  const { players: { Alice, Bob }, step, check } = context
  await before({ ...context, player: Alice }, "ender_chest[facing=west]", {}, { "2 1 2": "ender_chest[facing=west]" })
  await Bob.moveTo("0.5 1 1.5")
  await fill(Alice, { "enderchest.0": ["stone", 3] })
  await Alice.use(POS, WEST)
  await Bob.use(POS, WEST)
  await step()
  const window = Alice.window()!
  await window.click(0)
  await window.click(5)
  await step()
  check("in the first", { Alice: window.items, Bob: Bob.window()!.items })
  await window.close()
  await Alice.use("2 1 2", WEST)
  await step()
  await Alice.command("item replace entity @s enderchest.7 with dirt 3")
  await step()
  check("in the second", Alice.window()!.items)
  await Alice.command("item replace entity @s enderchest.* with air")
})

test("window: the pages of a lectern", { players }, async (context) => {
  const { players: { Alice, Bob }, step, check } = context
  await before({ ...context, player: Alice }, "lectern[facing=west,has_book=true]", {}, { "3 1 0": "comparator[facing=west]" })
  await Alice.command(`data merge block ${AT} {Book:{id:written_book,count:1,components:{written_book_content:{title:T,author:A,pages:[a,b,c,d]}}}}`)
  await Bob.moveTo("0.5 1 1.5")
  await Alice.use(POS, WEST)
  await Bob.use(POS, WEST)
  await step()
  const window = Alice.window()!
  const after: Record<string, string> = { open: `${window.type} ${window.title}: ${window.values()}` }
  for (const [index, button] of [1, 2, 2, 2, 2, 1, 101, 150, 100, 0, 7].entries()) {
    await window.press(button)
    await step(3)
    after[`${index + 1}: ${button}`] = `page ${window.values()}, Bob ${Bob.window()!.values()}, ${await answers({ ...context, player: Alice }, ["data get block 4 65 1 OutputSignal"])}`
  }
  await window.press(3)
  await step(2)
  check("after each button", after)
  check("the book is taken", { Alice: seen(Alice, window), Bob: Bob.window() })
})

test("window: a bundle in a chest", async (context) => {
  const { player, step, check } = context
  await before(context, "chest[facing=west]", {
    "hotbar.0": ["bundle"], "container.0": ["stone", 40], "container.1": ["dirt", 40], "container.2": ["ender_pearl", 5], "container.3": ["red_shulker_box"],
    "container.4": ["stone", 3], "container.5": ["bundle"], "container.7": ["iron_sword"],
  })
  await opens(context)
  const window = player.window()!
  const first = await clicked(context, window, [["hotbar.0"], [0], [1], [4], [3], [2], [10, 1], [10], [11], [10]])
  await window.choose(11, 1)
  const second = await clicked(context, window, [[11, 1], [20], [11, 1], [21], [7], [11], [5], [11], [5]])
  check("filled", first)
  check("emptied", second)
  await step()
})
