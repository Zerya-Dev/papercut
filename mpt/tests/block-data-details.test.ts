import { test, type Context, type Player } from "mpt"
import { answers } from "./data/answers.ts"

const AT = "3 65 1"
const POS = "2 1 0"
const WEST = { face: "west", at: "0 0.5 0.5" } as const
const get = `data get block ${AT}`
const answer = (text: string): string => text.replace(/^.*? -> (data )?/s, "")

/** Around the block at 2 1 0: a comparator, and a piston behind it. Its sound says when the comparator changed. */
const LISTENERS = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] } as const
const OPPOSITE = { north: "south", east: "west", south: "north", west: "east" } as const

function listeners(far: readonly string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(LISTENERS).flatMap(([side, [x, z]]) => {
    const at = (away: number): string => `${2 + x * away} 1 ${z * away}`
    const from = far.includes(side) ? 2 : 1
    return [
      ...(from === 2 ? [[at(1), "stone"]] : []),
      [at(from), `comparator[facing=${OPPOSITE[side as keyof typeof OPPOSITE]}]`],
      [at(from + 1), "piston[facing=up]"],
    ]
  }))
}

const moves = (player: Player): string[] => player.saw("sound").flatMap(({ sound, pos }) => {
  if (!sound.startsWith("block.piston") || !pos) return []
  const [x, , z] = pos
  return [`${sound.replace("block.piston.", "")} ${Math.abs(x! - 2.5) > Math.abs(z! - 0.5) ? (x! > 2.5 ? "east" : "west") : z! > 0.5 ? "south" : "north"}`]
})

for (const [name, far] of [["beside it", []], ["behind a block", ["north", "east", "south", "west"]], ["both", ["north", "west"]]] as const) {
  test(`comparator: who is told first (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 13 })
    await scene.place(listeners(far))
    await player.moveTo("0.5 5 0.5")
    const order: Record<string, string> = {}
    const moved = async (command: string): Promise<string> => {
      const had = moves(player).length
      await player.command(command)
      await step(8)
      return moves(player).slice(had).join(", ") || "nothing"
    }
    await moved(`setblock ${AT} barrel`)
    order["/item"] = await moved(`item replace block ${AT} container.0 with stone`)
    order["/data"] = await moved(`data merge block ${AT} {Items:[]}`)
    for (const state of ["chest{Items:[{Slot:0b,id:stone}]}", "lectern[has_book=true]{Book:{id:writable_book}}", "beehive[honey_level=3]", "composter[level=8]"]) {
      for (const way of ["replace", "destroy"]) {
        const block = /^\w+/.exec(state)![0]
        order[`${block} comes`] = await moved(`setblock ${AT} ${state}`)
        order[`${block} goes, ${way}`] = await moved(`setblock ${AT} air ${way}`)
        await moved(`setblock ${AT} barrel`)
        await moved(`setblock ${AT} air`)
      }
    }
    check("pistons", order)
  })
}

for (const [name, far] of [["beside it", []], ["behind a block", ["north", "east", "south", "west"]], ["both", ["north", "west"]]] as const) {
  test(`comparator: a hive under the hand of a player (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 13 })
    await scene.place(listeners(far))
    await player.command("gamemode survival")
    const order: Record<string, string> = {}
    for (const block of ["beehive[honey_level=3]", "composter[level=8]", "lectern[has_book=true]{Book:{id:writable_book}}"]) {
      for (const [tool, enchantments] of [["axe", "{}"], ["silk touch", "{silk_touch:1}"]]) {
        await player.command(`setblock ${AT} ${block}`)
        await player.command(`item replace entity @s weapon.mainhand with netherite_axe[enchantments=${enchantments}]`)
        await player.moveTo("2.5 2 0.5", { ground: true })
        await step(8)
        const had = moves(player).length
        await player.break(POS, "start")
        await step(40)
        await player.break(POS, "stop")
        await step(8)
        order[`${/^\w+/.exec(block)![0]}, ${tool}`] = moves(player).slice(had).join(", ") || "nothing"
      }
    }
    check("pistons", order)
  })
}

const CONTENTS = {
  "chest{Items:[{Slot:26b,id:stick},{Slot:0b,id:apple},{Slot:5b,id:diamond}]}": "netherite_axe",
  "red_shulker_box{Items:[{Slot:0b,id:apple}]}": "netherite_pickaxe",
  "furnace{Items:[{Slot:2b,id:glass},{Slot:0b,id:stone},{Slot:1b,id:coal}]}": "netherite_pickaxe",
  "brewing_stand{Items:[{Slot:3b,id:nether_wart},{Slot:0b,id:glass_bottle}]}": "netherite_pickaxe",
  "jukebox[has_record=true]{RecordItem:{id:music_disc_cat}}": "netherite_axe",
  "lectern[has_book=true]{Book:{id:writable_book}}": "netherite_axe",
  "decorated_pot{item:{id:stick}}": "stick",
  "chiseled_bookshelf[slot_0_occupied=true,slot_5_occupied=true]{Items:[{Slot:5b,id:enchanted_book},{Slot:0b,id:book}]}": "netherite_axe",
}

/** The new things in the order in which the player heard of them. */
function fallen(player: Player, told: number): string {
  return player.saw("entity").slice(told).flatMap((probe) => {
    if (probe.change === "equip" && probe.slot === "item" && probe.item) return [probe.item]
    return probe.change === "appear" && probe.entity.startsWith("experience_orb") ? ["orb"] : []
  }).filter((what, index, all) => what !== "orb" || all[index - 1] !== "orb").join(", ")
}

/** With experience, and with food that a campfire throws out in the next tick, because it needs no more time. */
const COOKED = {
  "furnace{Items:[{Slot:2b,id:glass},{Slot:0b,id:stone},{Slot:1b,id:coal}],RecipesUsed:{glass:30}}": "netherite_pickaxe",
  "campfire{Items:[{Slot:3b,id:beef},{Slot:0b,id:potato}]}": "netherite_axe",
}

const BY_HAND = ["by hand", "destroy", "replace"]
for (const [name, ways, contents] of [["by hand and by command", BY_HAND, CONTENTS], ["by an explosion", ["explosion"], CONTENTS], ["furnace and campfire", BY_HAND, COOKED]] as const) {
  test(`block data: what falls first (${name})`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("obsidian", { size: 7 })
    await player.command("gamerule block_drops true")
    await player.command("gamemode survival")
    await player.moveTo("-1.5 1 0.5", { ground: true })
    const order: Record<string, string> = {}
    for (const [state, tool] of Object.entries(contents)) {
      for (const way of ways) {
        await player.command(`setblock ${AT} ${state}`)
        await player.command(`item replace entity @s weapon.mainhand with ${tool}[enchantments={efficiency:5}]`)
        await step()
        const told = player.saw("entity").length
        if (way === "by hand") {
          await player.break(POS, "start")
          await step(12)
          await player.break(POS, "stop")
        } else if (way === "explosion") {
          await player.command("gamemode creative")
          await player.command("summon tnt 3.5 66 1.5 {fuse:0,explosion_power:6f}")
        } else await player.command(`setblock ${AT} air ${way}`)
        await step(3)
        order[`${/^\w+/.exec(state)![0]} ${way}`] = `${fallen(player, told)}; ${player.block(POS)}`
        await player.command(`setblock ${AT} air`)
        await player.command("kill @e[type=!player]")
        await player.command("gamemode survival")
        await step(2)
      }
    }
    check("order", order)
  })
}

const MORE = "lore=[x],custom_data={a:1},item_name=Other,rarity=epic,max_stack_size=3"
const PLACED = [
  `chest[${MORE},custom_name=Name,lock={items:stick}]`,
  `red_shulker_box[${MORE},custom_name=Name,container=[{slot:0,item:stone}]]`,
  `white_banner[${MORE},custom_name=Name,tooltip_display={hide_tooltip:true},banner_patterns=[{pattern:stripe_top,color:red}]]`,
  `decorated_pot[${MORE},custom_name=Name,pot_decorations={front:angler_pottery_sherd}]`,
  `player_head[${MORE},custom_name=Name,note_block_sound="block.stone.break"]`,
  `beehive[${MORE},custom_name=Name]`,
  `oak_sign[${MORE},custom_name=Name,sign_text_front={messages:[a,b,c,d]}]`,
  `ender_chest[${MORE},custom_name=Name]`,
  `barrel[!max_stack_size,!rarity,!container]`,
  `stone[${MORE},custom_name=Name]`,
]

test("block data: components that a block does not use", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("obsidian", { size: 7 })
  await player.command("gamerule block_drops true")
  await player.moveTo("-1.5 1 0.5", { ground: true })
  const kept: Record<string, string> = {}
  for (const item of PLACED) {
    const name = /^\w+/.exec(item)![0]
    await player.command("gamemode survival")
    await player.command(`item replace entity @s weapon.mainhand with ${item}`)
    await player.use("2 0 0")
    await step()
    kept[`${name}, the block`] = answer((await answers(context, [get]))[0]!)
    const tool = /ender|shulker|stone/.test(name) ? "netherite_pickaxe" : "netherite_axe"
    await player.command(`item replace entity @s weapon.mainhand with ${tool}[enchantments={efficiency:5,silk_touch:1}]`)
    await step()
    const told = player.saw("entity").length
    await player.break(POS, "start")
    await step(80)
    await player.break(POS, "stop")
    await step(2)
    kept[`${name}, broken`] = fallen(player, told)
    await player.command(`setblock ${AT} air`)
    await player.command("kill @e[type=!player]")
    await step(2)
  }
  check("kept", kept)
})

const TEXTS = "front_text:{messages:[a,'','',''],has_glowing_text:0b},back_text:{messages:[b,'','',''],has_glowing_text:0b}"

/** Each state with the yaw of its front. */
const SIGNS = {
  standing: [0, 1, 2, 4, 7, 8, 12, 15].map((rotation) => [`oak_sign[rotation=${rotation}]`, rotation * 22.5] as const),
  hanging: [0, 3, 8, 14].map((rotation) => [`oak_hanging_sign[rotation=${rotation}]`, rotation * 22.5] as const),
  "on a wall": ["south", "west", "north", "east"].map((facing, index) => [`oak_wall_sign[facing=${facing}]`, index * 90] as const),
  "hanging at a wall": ["south", "west", "north", "east"].map((facing, index) => [`oak_wall_hanging_sign[facing=${facing}]`, index * 90] as const),
}

/** Which side of the sign changes when a player at x, z uses glow ink on it. */
async function sideAt(context: Context, x: number, z: number): Promise<string> {
  const { player, step } = context
  await player.command(`data merge block ${AT} {${TEXTS}}`)
  await player.command(`tp @s ${x.toFixed(4)} 65 ${z.toFixed(4)}`)
  await step()
  await player.use(POS, { face: "north" })
  await step()
  const [data] = await answers(context, [get])
  return ["front", "back"].filter((side) => new RegExp(`${side}_text: \\{[^}]*has_glowing_text: 1b`).test(data!)).join(" and ") || "none"
}

for (const [name, states] of Object.entries(SIGNS)) {
  test(`sign: which side is the front, by the angle (${name})`, async (context) => {
    const { scene, player, check } = context
    await scene.floor("stone", { size: 9 })
    await player.command("item replace entity @s weapon.mainhand with glow_ink_sac")
    const sides: Record<string, string> = {}
    for (const [state, yaw] of states) {
      await player.command(`setblock ${AT} ${state}{${TEXTS}}`)
      const seen: string[] = []
      // Only straight beside the block is it exactly 90 degrees.
      for (const beside of [0, 60, 89, ...(yaw % 90 === 0 ? [90, -90] : []), 91, 180, -91, -89]) {
        const angle = ((yaw + beside) * Math.PI) / 180
        seen.push(`${beside} ${await sideAt(context, 3.5 - Math.sin(angle) * 2, 1.5 + Math.cos(angle) * 2)}`)
      }
      sides[state] = seen.join(", ")
    }
    check("sides", sides)
  })
}

test("sign: which side is the front, close to the board", async (context) => {
  const { scene, player, check } = context
  await scene.floor("stone", { size: 9 })
  await player.command("item replace entity @s weapon.mainhand with glow_ink_sac")
  const sides: Record<string, string> = {}
  for (const state of ["oak_wall_sign[facing=west]", "oak_wall_hanging_sign[facing=west]", "oak_sign[rotation=4]", "oak_hanging_sign[rotation=4]"]) {
    await player.command(`setblock ${AT} ${state}{${TEXTS}}`)
    const seen: string[] = []
    for (const x of [3.3, 3.45, 3.5, 3.55, 3.9, 3.93, 3.9375, 3.95, 4.2]) seen.push(`${x} ${await sideAt(context, x, 3.5)}`)
    sides[state] = seen.join(", ")
  }
  check("sides", sides)
})

const LINES = {
  plain: "a",
  empty: "''",
  colored: "{text:a,color:red,bold:true}",
  "with parts": "{text:a,color:red,extra:[{text:b,color:blue}]}",
  "with a translated part": "{text:a,extra:[{translate:'block.minecraft.stone'}]}",
  "a list that starts with text": "[{text:''},{translate:'block.minecraft.stone'}]",
  "a list that starts with a translation": "[{translate:'block.minecraft.stone'},{text:a}]",
  translated: "{translate:'block.minecraft.stone'}",
  "translated, unknown": "{translate:'a.b',fallback:a}",
  key: "{keybind:'key.jump'}",
  selector: "{selector:'@p'}",
  data: "{nbt:x,storage:'a:b'}",
  "with an insertion": "{text:a,insertion:b}",
}

async function afterWriting(context: Context, data: Record<string, string>, first: readonly string[] = []): Promise<Record<string, string>> {
  const { scene, player, step } = context
  await scene.floor("stone", { size: 5 })
  for (const command of [...first, "gamemode survival"]) await player.command(command)
  await player.moveTo("0.5 1 0.5", { ground: true })
  const after: Record<string, string> = {}
  for (const [name, text] of Object.entries(data)) {
    await player.command(`setblock ${AT} air`)
    await player.command(`setblock ${AT} oak_sign[rotation=4]{${text}}`)
    await step()
    await player.use(POS, WEST)
    await step()
    await player.write(POS, ["", "", "", "new"])
    await step()
    after[name] = answer((await answers(context, [`${get} front_text.messages`]))[0]!)
  }
  return after
}

const second = (line: string): string => `front_text:{messages:['',${line},'','']}`

test("sign: which lines can be written over", async (context) => {
  const lines = Object.fromEntries(Object.entries(LINES).map(([name, line]) => [name, second(line)]))
  context.check("lines", await afterWriting(context, { ...lines, "translated on the back": `back_text:{messages:['',${LINES.translated},'','']}` }))
})

test("sign: scores, names and data that operators put on it", async (context) => {
  const first = ["scoreboard objectives add o dummy", "scoreboard players set @s o 7", "data merge storage a:b {x:5}"]
  const lines = { score: "{score:{name:'@p',objective:o}}", selector: LINES.selector, data: LINES.data }
  context.check("lines", await afterWriting(context, Object.fromEntries(Object.entries(lines).flatMap(([name, line]) => [
    [name, second(line)], [`${name}, for operators`, `allow_op_features:1b,${second(line)}`],
  ])), first))
})

const CRACKED_TEXTS = [
  "{text:a,color:nope}", "{text:a,bold:x}", "{text:a,bold:5}", "{text:a,insertion:5}", "{text:a,font:'A B'}", "{text:a,shadow_color:x}", "{text:a,foo:1}",
  "{text:a,click_event:{action:nope}}", "{text:a,click_event:{action:run_command}}", "{text:a,click_event:{action:open_file,path:x}}", "{text:a,click_event:5}",
  "{text:a,hover_event:{action:nope}}", "{text:a,hover_event:{action:show_item,id:nope}}", "{text:a,hover_event:{action:show_text,value:{text:b,color:nope}}}",
  "{text:a,extra:[]}", "{text:a,extra:[b,{}]}", "{text:a,extra:[b,{text:c,color:nope}]}", "{text:a,extra:5}", "[a,{text:b,color:nope}]", "[a,{}]", "[]",
  "{text:a,score:{name:x}}", "{text:a,type:nope}", "{text:a,type:score}", "{translate:a,with:[{}]}", "{translate:a,with:[{text:b,bold:x}]}", "{translate:a,with:5}", "{translate:a,fallback:5}",
  "{text:a,color:nope,bold:1b}", "{color:red}", "5", "{keybind:5}",
]

for (const [where, block] of Object.entries({
  "the name of a chest": (text: string) => `chest{CustomName:${text}}`,
  "a line of a sign": (text: string) => `oak_sign{front_text:{messages:[z,${text},c,d]}}`,
  "a component of a block": (text: string) => `chest{components:{item_name:${text},lore:[b]}}`,
  "the name of an item in a chest": (text: string) => `chest{Items:[{Slot:0b,id:stone,components:{custom_name:${text},lore:[b]}}]}`,
})) {
  test(`block data: texts with a crack, ${where}`, async (context) => {
    await context.scene.floor("stone", { size: 5 })
    const left: Record<string, string> = {}
    for (const text of CRACKED_TEXTS) {
      const got = await answers(context, [`setblock 1 65 1 ${block(text)}`, "data get block 1 65 1", "setblock 1 65 1 air"])
      left[text] = answer(got[1]!)
    }
    context.check("left", left)
  })
}
