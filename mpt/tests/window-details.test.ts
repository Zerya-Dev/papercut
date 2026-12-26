import { test } from "mpt"
import { answers } from "./data/answers.ts"
import { AT, before, opens, POS, WEST } from "./data/windows.ts"

const players = ["Alice", "Bob"] as const
const get = `data get block ${AT}`
const answer = (text: string): string => text.replace(/^.*? -> (data )?/s, "")

test("comparator: halves of a double chest are told alone", async (context) => {
  const { player, step, check } = context
  await before(context, "chest[facing=west,type=left]", {}, {
    "2 1 -1": "chest[facing=west,type=right]", "3 1 0": "comparator[facing=west]", "3 1 -1": "comparator[facing=west]",
  })
  await player.command(`give @s stone 64`)
  const read: Record<string, string> = {}
  const strength = async (what: string): Promise<void> => {
    await step(4)
    const both = await answers(context, ["data get block 4 65 1 OutputSignal", "data get block 4 65 0 OutputSignal"])
    read[what] = both.map((text) => /-?\d+/.exec(text.replace(/^.* -> /, ""))?.[0] ?? text).join(" and ")
  }
  await strength("empty")
  await player.command(`item fill block ${AT} container.* with stone 64`)
  await strength("one half full by command")
  await player.command("item fill block 3 65 0 container.* with stone 64")
  await strength("the other half full by command")
  await player.command(`item replace block ${AT} container.0 with air`)
  await strength("one slot emptied by command")
  await opens(context)
  await player.window()!.click(1)
  await strength("a stack taken by a click")
  await player.window()!.close()
  await player.command(`setblock ${AT} air`)
  await strength("one half gone")
  check("beside the first and the second", read)
})

const PAGES = "[{nbt:x,storage:'a:b'},{selector:'@s'},{selector:'@p'},{translate:'block.minecraft.stone'}]"
const BOOK = `written_book[written_book_content={title:T,author:A,pages:${PAGES}}]`

test("lectern: when a book gets its data and names", async (context) => {
  const { player, step, check } = context
  await before(context, "lectern[facing=west]")
  const read: Record<string, string> = {}
  const look = async (what: string, command = `${get} Book.components`): Promise<void> => {
    await step()
    read[what] = answer((await answers(context, [command]))[0]!)
  }
  const inHand = "data get entity @s SelectedItem.components"
  await player.command("data merge storage a:b {x:1}")
  await player.command("gamemode creative")
  await player.command(`item replace entity @s weapon.mainhand with ${BOOK}`)
  await look("in the hand", inHand)
  await player.use(POS, WEST)
  await look("put on it")
  await look("still in the hand of a creative player", inHand)
  await player.command("data merge storage a:b {x:2}")
  await player.use(POS, WEST)
  await look("opened later")
  await player.window()!.press(2)
  await look("turned later")
  await player.command("clear @s")
  await player.window()!.press(3)
  await step(3)
  read["taken"] = Object.values(player.inventory).join(" | ")
  await player.command("clear @s")
  await player.command(`data merge block ${AT} {Book:{id:written_book,components:{written_book_content:{title:T,author:A,pages:${PAGES}}}}}`)
  await look("by /data")
  await player.command("data merge storage a:b {x:3}")
  await player.command(`setblock ${AT} lectern[facing=west,has_book=true]{Book:{id:written_book,components:{written_book_content:{title:T,author:A,pages:${PAGES}}}}}`)
  await look("by /setblock")
  await player.command("data merge storage a:b {x:4}")
  await player.command(`setblock ${AT} air`)
  await player.command(`item replace entity @s weapon.mainhand with lectern[block_entity_data={id:lectern,Book:{id:written_book,components:{written_book_content:{title:T,author:A,pages:${PAGES}}}}}]`)
  await player.use("2 0 0")
  await look("placed with the lectern")
  await player.command(`setblock ${AT} chest`)
  await player.command(`item replace block ${AT} container.0 with ${BOOK}`)
  await look("in a chest", `${get} Items[0].components`)
  await player.command(`item replace entity @s weapon.mainhand with ${BOOK}`)
  await player.moveTo("0.5 1 0.5", { yaw: 0, pitch: -90 })
  await step()
  await player.useAhead(4)
  await look("read in the hand", inHand)
  check("books", read)
})

/** What each place around the chest at 2 1 0 gets. */
const AROUND = {
  "wire in the north": "2 1 -1", "wire in the south": "2 1 1", "trapdoor above": "2 2 0", "wire behind a block in the east": "4 1 0",
  "lamp beside the block below": "3 0 0", "lamp under the block below": "2 -1 0", "lamp under the wire's block": "4 -1 0",
}

for (const [name, chest, more] of [
  ["one", "trapped_chest[facing=west]", {}],
  ["a pair", "trapped_chest[facing=west,type=left]", { "2 1 -1": "trapped_chest[facing=west,type=right]", "2 1 -2": "redstone_wire[north=side,south=side]" }],
] as const) {
  test(`trapped chest: what its power reaches (${name})`, { players }, async (context) => {
    const { players: { Alice, Bob }, step, check } = context
    const places = Object.entries(AROUND).filter(([, pos]) => pos !== "2 1 -1" || name === "one")
    await before({ ...context, player: Alice }, chest, {}, {
      ...(name === "one" && { "2 1 -1": "redstone_wire[north=side,south=side]" }), "2 1 1": "redstone_wire[north=side,south=side]", "2 2 0": "iron_trapdoor[facing=west]", "3 1 0": "stone", "4 1 0": "redstone_wire[east=side,west=side]",
      "3 0 0": "redstone_lamp", "2 -1 0": "redstone_lamp", "4 -1 0": "redstone_lamp", ...more,
    })
    await Bob.command("gamemode survival")
    await Bob.moveTo("0.5 1 1.5", { ground: true })
    const power: Record<string, string> = {}
    const look = async (what: string, ...actions: Promise<void>[]): Promise<void> => {
      await Promise.all(actions)
      for (const tick of [1, 2, 6]) {
        await step(tick === 6 ? 4 : 1)
        const shown = places.map(([place, pos]) => `${place} ${/power=\d+|open=\w+|lit=\w+/.exec(Alice.block(pos))?.[0]}`)
        if (name === "a pair") shown.push(`wire beside the other half ${/power=\d+/.exec(Alice.block("2 1 -2"))![0]}`)
        power[`${what}, tick ${tick}`] = shown.join(", ")
      }
    }
    await look("nobody")
    await look("one looks in", Alice.use(POS, WEST))
    await look("two look in", Bob.use(POS, WEST))
    await look("one leaves", Alice.window()!.close())
    await look("nobody again", Bob.window()!.close())
    await Bob.command("gamemode spectator")
    await step()
    await look("a spectator looks in", Bob.use(POS, WEST))
    check("power", power)
  })
}

/** Around the table at a distance of two, but not where the player stands. */
const SHELVES = [-2, -1, 0, 1, 2].flatMap((x) => [-2, -1, 0, 1, 2].flatMap((z) => (Math.max(Math.abs(x), Math.abs(z)) === 2 && (x !== -2 || z !== 0) ? [`${3 + x} 65 ${1 + z}`] : []))).slice(0, 15)

test("enchanting: what a creative player pays", async (context) => {
  const { player, step, check } = context
  await before(context, "enchanting_table")
  for (const pos of SHELVES) await player.command(`setblock ${pos} bookshelf`)
  await step()
  const paid: Record<string, string> = {}
  for (const [mode, levels, points, lapis, button] of [
    ["survival", 30, 5, 5, 2], ["survival", 29, 0, 5, 2], ["creative", 30, 5, 5, 2], ["creative", 30, 5, 0, 1], ["creative", 5, 9, 1, 2], ["creative", 2, 5, 1, 2], ["creative", 0, 3, 0, 0],
  ] as const) {
    await player.command(`gamemode ${mode}`)
    await player.command("clear @s")
    await player.command("give @s iron_sword")
    if (lapis) await player.command(`give @s lapis_lazuli ${lapis}`)
    await player.command("experience set @s 0 points")
    await player.command(`experience set @s ${levels} levels`)
    await player.command(`experience set @s ${points} points`)
    await step()
    const [seed] = await answers(context, ["data get entity @s XpSeed"])
    await opens(context)
    const window = player.window()!
    await window.click("hotbar.0", { input: "quick_move" })
    if (lapis) await window.click("hotbar.1", { input: "quick_move" })
    await step()
    await window.press(button)
    await step()
    const things = Object.values(window.items).map((item) => item.replace(/\[enchantments=.*\]/, "[enchanted]")).join(", ")
    await window.close()
    const [level, part, total, after] = await answers(context, ["data get entity @s XpLevel", "data get entity @s XpP", "data get entity @s XpTotal", "data get entity @s XpSeed"])
    paid[`${mode}, ${levels} levels and ${points} points, ${lapis} lapis, button ${button}`] =
      `level ${answer(level!)}, bar ${answer(part!)}, total ${answer(total!)}; ${after === seed ? "the same number" : "a new number"}; ${things}`
  }
  check("paid", paid)
})
