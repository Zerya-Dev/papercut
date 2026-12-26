import { test, type Context, type Player } from "mpt"
import { answers } from "./data/answers.ts"
import { MISFITS } from "./data/misfits.ts"

const players = ["Alice", "Bob"] as const

/** The same block for the test and for commands. */
const POS = "2 1 0"
const AT = "3 65 1"

const get = `data get block ${AT}`
const setblock = (state: string): string => `setblock ${AT} ${state}`
const FULL_CHEST = 'chest{Items:[{Slot:0b,id:"minecraft:stone",count:3},{Slot:5b,id:diamond,count:7,components:{custom_name:Gem}},{Slot:26b,id:stick,count:1}],CustomName:Box}'

/** The new items since the last time. */
const itemsOf = (player: Player, told = new Set<string>()): string[] => {
  const counts = new Map<string, number>()
  for (const probe of player.saw("entity")) {
    if (probe.change !== "equip" || probe.slot !== "item" || !probe.item || told.has(probe.entity)) continue
    // Two stacks may become one later, which is not another drop.
    told.add(probe.entity)
    counts.set(probe.item, (counts.get(probe.item) ?? 0) + (probe.count ?? 1))
  }
  return [...counts].map(([item, count]) => `${count} ${item}`).sort()
}

/** Vaults, spawners and gateways change by themselves, so they are not here. */
const KEEP_DATA = {
  containers: ["chest", "trapped_chest", "copper_chest", "ender_chest", "barrel", "shulker_box", "dispenser", "dropper", "hopper", "crafter", "furnace", "smoker", "blast_furnace", "brewing_stand", "campfire", "jukebox", "lectern", "chiseled_bookshelf", "oak_shelf", "decorated_pot"],
  others: ["oak_sign", "oak_hanging_sign", "white_banner", "skeleton_skull", "beacon", "enchanting_table", "beehive", "bell", "comparator", "daylight_detector", "conduit", "suspicious_sand", "command_block", "structure_block", "jigsaw", "end_portal", "flower_pot", "white_bed", "stone"],
}

for (const [name, blocks] of Object.entries(KEEP_DATA)) {
  test(`block data: fresh blocks (${name})`, async (context) => {
    await context.scene.floor("stone", { size: 5 })
    context.check("answers", await answers(context, blocks.flatMap((block) => [setblock(block), get])))
  })
}

test("block data: paths and scales", async (context) => {
  const paths = [
    "CustomName", "Items", "Items[0].count", "Items[-1].id", "Items[].id", "Items[{Slot:5b}].count", 'Items[1].components."minecraft:custom_name"', "Items[3]", "Items[-4]",
    "nothing", "nothing.more", "x", "x 2", "x 0.5", "x -1", "Items 2", "CustomName 2", '{id:"minecraft:chest"}.x', "{id:x}.y", "Items{a:1}", ".", "Items.", "Items[", "Items[x]", "Items[0]x", "Items[0", "a{b", "x x",
  ]
  const others = ["data get block 4 65 1", "data get entity @a", "data get entity Nobody"]
  context.check("answers", await answers(context, [setblock(FULL_CHEST), get, ...paths.map((path) => `${get} ${path}`), ...others]))
})

test("block data: changed with /data", async (context) => {
  const modify = (text: string): string => `data modify block ${AT} ${text}`
  const merge = (text: string): string => `data merge block ${AT} ${text}`
  const remove = (text: string): string => `data remove block ${AT} ${text}`
  const changes = [
    merge("{CustomName:New}"), merge("{CustomName:New}"), merge("{}"), merge("{nothing:1}"), merge('{x:9,id:"minecraft:barrel"}'),
    modify("CustomName set value Other"), modify("CustomName set value Other"), modify("Items[0].count set value 9"), modify("Items[0].count set value 200"),
    modify("Items append value {id:apple,count:2,Slot:9b}"), modify("Items prepend value {id:bread,count:2,Slot:9b}"), modify("Items insert 1 value {id:cake,count:1,Slot:30b}"),
    modify("Items append value {id:apple,count:2}"), modify("Items append value {id:nothing,count:2,Slot:12b}"), modify("Items append value 5"),
    modify("components merge value {lore:[x],damage:3}"), modify("components set value {nothing:1}"),
    remove("Items[0]"), remove('Items[{id:"minecraft:apple"}]'), remove("nothing"), remove("CustomName"), remove("Items"), remove("id"),
  ]
  context.check("answers", await answers(context, [setblock(FULL_CHEST), ...changes.flatMap((change) => [change, get])]))
})

test("block data: what does not fit", async (context) => {
  await context.scene.floor("stone", { size: 5 })
  const left: Record<string, string[]> = {}
  for (const block of MISFITS) {
    const got = await answers(context, [`setblock 1 65 1 ${block}`, "data get block 1 65 1", "setblock 1 65 1 air"])
    left[block] = got.slice(0, 2).map((answer) => answer.split(" -> ")[1]!)
  }
  context.check("left", left)
})

test("commands: which blocks take items", async (context) => {
  const { scene, check } = context
  await scene.floor("stone", { size: 5 })
  const put = (item: string, slot = 0) => `item replace block 1 65 1 container.${slot} with ${item}`
  for (const [block, commands] of Object.entries({
    campfire: [put("beef")], lectern: [put("writable_book")], suspicious_sand: [put("stone")], jukebox: [put("stone"), put("air"), put("music_disc_cat")],
    chiseled_bookshelf: [put("stone"), put("book", 2), put("stone", 2), put("air", 2), put("book", 5)], "chiseled_bookshelf[facing=south]": [put("air"), put("book"), put("air", 1)], decorated_pot: [put("stone")], oak_shelf: [put("stone", 1)],
  })) {
    check(block, await answers(context, [`setblock 1 65 1 ${block}`, ...commands].flatMap((command) => [command, "data get block 1 65 1"])).then((read) => read.map((text) => text.replace(/ticks_since_song_started: \d+L, /, ""))))
  }
})

test("block data: fields that nobody knows", async (context) => {
  const { player, server, step, check } = context
  await context.scene.floor("stone", { size: 5 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  const cow = "@e[type=cow,limit=1]"
  const chest = "data get block 3 65 1"
  const look = [chest, "data get block 3 65 2", `data get entity ${cow} foo`, `data get entity ${cow} Tags`, `data get entity ${cow} equipment`, `data get entity ${cow} data`]
  check("made", await answers(context, [
    'setblock 3 65 1 chest[facing=west]{foo:1,Items:[{Slot:0b,id:stone,count:3,foo:1,components:{custom_data:{foo:1}}}]}',
    "setblock 3 65 2 chest{foo:1}",
    `summon cow 3.5 65 3.5 {NoAI:1b,foo:1,Tags:[a],data:{foo:1},equipment:{mainhand:{id:stone,count:1,foo:1}}}`,
    ...look,
  ]))
  check("merged", await answers(context, [
    "data merge block 3 65 1 {foo:2}", "data merge block 3 65 1 {foo:2,CustomName:Box}", "data modify block 3 65 1 foo set value 3", "data modify block 3 65 1 Items[0].foo set value 3",
    `data merge entity ${cow} {foo:2}`, `data merge entity ${cow} {foo:2,Tags:[b]}`, ...look,
  ]))
  const items = [
    'id:stone,count:1,components:{"minecraft:foo":1}', 'id:stone,count:1,components:{"minecraft:foo":1,custom_data:{a:1}}', 'id:stone,count:1,components:{"a:foo":1}', "id:stone,count:1,components:{damage:x,custom_data:{a:1}}",
    'id:red_shulker_box,count:1,components:{container:[{slot:0,item:{id:stone,count:1,components:{"minecraft:foo":1}}},{slot:1,item:{id:dirt,count:1,foo:1}}]}',
    "id:red_shulker_box,count:1,components:{container:[{slot:0,item:{id:foo,count:1}},{slot:1,item:{id:dirt,count:1}}]}",
  ].map((item, slot) => `{Slot:${slot}b,${item}}`)
  check("components", await answers(context, [`setblock 3 65 3 chest{Items:[${items}]}`, ...items.map((_, slot) => `data get block 3 65 3 Items[{Slot:${slot}b}]`)]))
  await player.use(POS, FRONT)
  await step()
  await player.window()!.click(0)
  await step()
  await player.window()!.close()
  await step()
  check("opened and changed", await answers(context, look))
  await server.restart()
  await player.join()
  await step()
  check("after a restart", await answers(context, [...look, "data get block 3 65 3"]))
})

test("storage: paths that are set, joined, cut and removed", async (context) => {
  const id = "mpt:paths"
  const modify = (text: string): string => `data modify storage ${id} ${text}`
  const changes = [
    "n set value 2", "p.q.r set value 1", "p.l[0] set value 1", "p.m[] set value 1", "p.m[] set value 2", "l[] set value 7", "l append value 8", "l append value x",
    "l insert 1 value 9", "l insert -1 value 10", "l insert -2 value 11", "l insert 99 value 12", "arr append value 4", "arr append value x", "n append value 1",
    "o.b[{k:1}].v set value new", "o.b[{k:9}].v set value nine", "o merge value {a:2b,c:3}", "o.b[] merge value {t:1b}", "n merge value {a:1}", "o merge value 5",
    `copy set from storage ${id} l[]`, `l append from storage ${id} o.b[].k`, `l prepend from storage ${id} arr[]`,
    ...["", " 1", " 1 3", " -3 -1", " 3 9", " 4 2"].map((part) => `t set string storage ${id} s${part}`), `t set string storage ${id} n`, `t set string storage ${id} o`,
    "{a:1} set value 1", "q{a:1}.z set value 3", "q{a:2}.z set value 3", `nul set from storage ${id} nothing`,
  ].map(modify)
  const start = `data merge storage ${id} {n:1,s:hello,l:[1,2,3],o:{a:1b,b:[{k:1,v:x},{k:2,v:y},{k:1,v:z}]},f:2.7d,neg:-2.5f,arr:[I;1,2,3]}`
  const reads = ["f 10", "neg 1", "s 2", "o.b[{k:1}].v", "o.b[{k:2}].v", "arr[1]"].map((path) => `data get storage ${id} ${path}`)
  const remove = (path: string): string => `data remove storage ${id} ${path}`
  const last = [remove("o.b[{k:1}]"), remove("l[]"), remove("{n:2}"), remove("n"), remove("n")]
  context.check("answers", await answers(context, [start, ...reads, ...[...changes, ...last].flatMap((change) => [change, `data get storage ${id}`])]))
  for (const name of ["s", "l", "o", "f", "neg", "arr", "p", "q", "t", "copy"]) await context.player.command(remove(name))
})

test("block data: {} in /setblock", async (context) => {
  const states = [
    "chest{CustomName:A}", "chest{CustomName:A}", "chest{CustomName:B}", "chest", "chest[facing=east]", "chest[facing=east]{Items:[{id:stone,count:1,Slot:0b}]}", "chest{}",
    'barrel{CustomName:C,id:"minecraft:chest",x:5}', "stone{a:1}", "stone{a:1}", "chest{Items:5}", "chest{CustomName:A} keep", "chest{a", "chest {a:1}",
  ]
  context.check("answers", await answers(context, states.flatMap((state) => [setblock(state), get])))
})

test("block data: {} in /fill, /clone and /execute", async (context) => {
  const fill = (text: string): string => `fill 3 65 4 5 65 4 ${text}`
  const asks = ["barrel", "barrel{CustomName:N}", "barrel{CustomName:M}", "barrel{Items:[]}", "#minecraft:crops{a:1}"].map((what) => `execute if block 4 65 4 ${what}`)
  const all = [
    fill("chest{CustomName:A}"), fill("chest{CustomName:A}"), "data get block 4 65 4 CustomName", fill("barrel{CustomName:B} replace chest{CustomName:B}"),
    "setblock 4 65 4 chest{CustomName:B,Items:[{id:stone,count:1,Slot:0b}]}", fill("barrel{CustomName:N} replace chest{CustomName:B}"), ...asks,
    "execute if data block 4 65 4 CustomName", "execute if data block 4 65 4 nothing", "execute if data block 4 66 4 x",
    setblock("chest{CustomName:A,Items:[{id:stone,count:1,Slot:0b},{id:dirt,count:2,Slot:1b}]}"),
    ...['{id:"minecraft:dirt"}', "{Slot:0b},{Slot:1b}", "{Slot:1b},{Slot:0b}", "{Slot:1b},{Slot:7b}", ""].map((items) => `execute if block ${AT} chest{Items:[${items}]}`),
    `clone ${AT} ${AT} 3 65 7`, "data get block 3 65 7", `clone ${AT} ${AT} 3 65 8 replace move`, "data get block 3 65 8", get,
  ]
  context.check("answers", await answers(context, all))
})

const CARRY_DATA = [
  "chest[block_entity_data={id:chest,Items:[{id:stone,count:3,Slot:4b}],CustomName:Data}]",
  "chest[container=[{slot:1,item:stone}],custom_name=Name,lore=[x],damage=3]",
  "barrel[container=[{slot:3,item:{id:diamond,count:2}}],lock={items:stick}]",
  'chest[container_loot={loot_table:"minecraft:chests/simple_dungeon",seed:5}]',
  "red_shulker_box[container=[{slot:0,item:stone}],item_name=Other]",
  "furnace[block_entity_data={id:furnace,Items:[{id:coal,count:3,Slot:1b}],RecipesUsed:{glass:3}}]",
  "jukebox[block_entity_data={id:jukebox,RecordItem:{id:music_disc_cat,count:1}}]",
  "oak_sign[sign_text_front={messages:[a,b,c,d],color:red}]",
  "oak_sign[waxed={}]",
  "white_banner[banner_patterns=[{pattern:stripe_top,color:red}],custom_name=Flag]",
  "ender_chest[custom_name=X,container=[{slot:0,item:beef}]]",
  "lectern[block_entity_data={id:lectern,Book:{id:writable_book,count:1}}]",
  "command_block[block_entity_data={id:command_block,Command:hi}]",
]

for (const mode of ["survival", "creative"]) {
  test(`block data: from the item that is placed (${mode})`, async (context) => {
    const { scene, player, step, check } = context
    await scene.floor("stone", { size: 5 })
    await player.command(`gamemode ${mode}`)
    await player.moveTo("0.5 1 0.5", { ground: true })
    const read: string[] = []
    for (const item of CARRY_DATA) {
      await player.command(`item replace entity @s weapon.mainhand with ${item}`)
      await player.use("2 0 0")
      await step()
      read.push(...(await answers(context, [get])).map((answer) => `${item} ${answer}`))
      await player.command(setblock("air"))
      await step()
    }
    check("data", read)
  })
}

const WITH_CONTENTS = {
  chest: "Items:[{Slot:0b,id:stone,count:64},{Slot:26b,id:stick,count:20}],CustomName:Box",
  barrel: "Items:[{Slot:0b,id:stone,count:64}]",
  red_shulker_box: "Items:[{Slot:0b,id:stone,count:64}],CustomName:Red",
  "hopper[enabled=false]": "Items:[{Slot:0b,id:stone,count:64}]",
  dispenser: "Items:[{Slot:0b,id:stone,count:64}]",
  furnace: "Items:[{Slot:0b,id:stone,count:64},{Slot:2b,id:stick,count:20}]",
  brewing_stand: "Items:[{Slot:0b,id:potion,count:1}]",
  "jukebox[has_record=true]": "RecordItem:{id:music_disc_cat,count:1}",
  "lectern[has_book=true]": "Book:{id:writable_book,count:1}",
  decorated_pot: "item:{id:stick,count:4}",
  "chiseled_bookshelf[slot_0_occupied=true]": "Items:[{Slot:0b,id:book,count:1}]",
  oak_shelf: "Items:[{Slot:0b,id:stone,count:7}]",
  crafter: "Items:[{Slot:0b,id:stone,count:64}]",
}

for (const [name, how, rule] of [["destroy", "destroy", true], ["destroy without drops", "destroy", false], ["replace", "replace", true]] as const) {
  test(`block data: contents of blocks that go (${name})`, async ({ scene, player, step, check }) => {
    await scene.floor("stone", { size: 5 })
    await player.command(`gamerule block_drops ${rule}`)
    await player.moveTo("0.5 5 0.5")
    const drops: Record<string, string[]> = {}
    const told = new Set<string>()
    for (const [state, data] of Object.entries(WITH_CONTENTS)) {
      await player.command(setblock(`${state}{${data}}`))
      await player.command(setblock(`air ${how}`))
      await step()
      drops[state] = itemsOf(player, told)
      await player.command("kill @e[type=item]")
      await step(2)
    }
    check("drops", drops)
  })
}

test("block data: what stays of a block that breaks in creative mode", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  const told = new Set<string>()
  const drops: Record<string, string[]> = {}
  for (const rule of [true, false]) {
    await player.command(`gamerule block_drops ${rule}`)
    for (const state of [
      "beehive", "beehive[honey_level=3]", "beehive{bees:[{entity_data:{id:bee},ticks_in_hive:0,min_ticks_in_hive:600}]}",
      "bee_nest[honey_level=5]{bees:[{entity_data:{id:bee},ticks_in_hive:0,min_ticks_in_hive:600}]}", "beehive{components:{custom_name:Home}}",
      "shulker_box", "shulker_box{CustomName:Box}", "shulker_box{components:{custom_data:{a:1}}}", "shulker_box{Items:[{Slot:0b,id:stone}],CustomName:Box}",
      "decorated_pot{sherds:{front:angler_pottery_sherd}}", "banner{CustomName:Flag}".replace("banner", "red_banner"), "chest{CustomName:Box}",
    ]) {
      await player.command(setblock(state))
      await step()
      await player.break(POS)
      await step(2)
      // Bees count the ticks inside only in vanilla.
      drops[`${state} ${rule}`] = itemsOf(player, told).map((item) => item.replace(/,ticks_in_hive:\d+/, ""))
      await player.command("kill @e[type=item]")
      await step(2)
    }
  }
  check("drops", drops)
})

test("block data: a picked block", async ({ scene, player, step, check }) => {
  await scene.floor("stone", { size: 5 })
  await player.moveTo("0.5 1 0.5", { ground: true })
  for (const state of [
    "red_banner{patterns:[{pattern:creeper,color:lime}],CustomName:Flag}", "white_wall_banner{CustomName:Wall}", "red_banner{components:{custom_data:{a:1}}}",
    "decorated_pot{sherds:{front:angler_pottery_sherd}}", "decorated_pot", "decorated_pot{item:{id:stone}}", "copper_golem_statue[copper_golem_pose=star]", "copper_golem_statue",
    "copper_golem_statue{components:{custom_name:Statue}}", "chest{CustomName:Box}", "shulker_box{Items:[{Slot:0b,id:stone}],CustomName:Box}", "beehive[honey_level=3]",
    "beehive{bees:[{entity_data:{id:bee},ticks_in_hive:0,min_ticks_in_hive:600}]}", "player_head{profile:Notch}", "oak_sign{front_text:{messages:[a,b,c,d]}}",
    "beacon{CustomName:Light}", "enchanting_table{CustomName:Books}", "light[level=3]", "candle[candles=3]",
  ]) {
    await player.command("clear")
    await player.command(setblock(state))
    await step()
    await player.pick(POS)
    await step(2)
    check(state, player.inventory)
  }
})

const signal = `data get block 4 65 1 OutputSignal`

test("comparator: strength of a container by what is in it", async (context) => {
  await context.scene.floor("stone", { size: 9 })
  await context.scene.place({ "3 1 0": "comparator[facing=west]" })
  const items = (...slots: [number, string, number][]): string => `{Items:[${slots.map(([slot, id, count]) => `{Slot:${slot}b,id:${id},count:${count}}`).join(",")}]}`
  const all = (slots: number, id: string, count: number): string => items(...Array.from({ length: slots }, (_, slot) => [slot, id, count] as [number, string, number]))
  const states = [
    "barrel", `barrel${items([0, "stone", 1])}`, `barrel${all(2, "stone", 64)}`, `barrel${all(27, "stone", 32)}`, `barrel${all(26, "stone", 64)}`, `barrel${all(27, "stone", 64)}`, `barrel${all(27, "diamond_sword", 1)}`, `barrel${all(1, "ender_pearl", 16)}`,
    `hopper[enabled=false]${items([0, "stone", 22])}`, `hopper[enabled=false]${items([0, "stone", 23])}`, `hopper[enabled=false]${all(5, "stone", 64)}`,
    `furnace${items([2, "stone", 64])}`, `furnace${items([1, "stick", 64], [2, "stone", 64])}`, `brewing_stand${items([3, "stone", 1])}`, `crafter${all(3, "stone", 1)}`,
    "decorated_pot{item:{id:stick,count:32}}", "campfire{Items:[{Slot:0b,id:beef,count:1}]}", "ender_chest",
    ...["13", "cat", "pigstep"].map((disc) => `jukebox[has_record=true]{RecordItem:{id:music_disc_${disc},count:1}}`),
    ...[0, 1, 3, 9].map((page) => `lectern[has_book=true]{Page:${page},Book:{id:written_book,count:1,components:{written_book_content:{title:T,author:A,pages:[a,b,c,d]}}}}`),
    ...[-1, 0, 5].map((slot) => `chiseled_bookshelf{last_interacted_slot:${slot}}`), `oak_shelf[facing=west]${items([0, "stick", 1], [2, "stick", 1])}`, `oak_shelf[facing=east]${items([0, "stick", 1], [2, "stick", 1])}`,
  ]
  const read: string[] = []
  for (const state of states) {
    await context.player.command(setblock("air"))
    await context.player.command(setblock(state))
    await context.step(4)
    const [answer] = await answers(context, [signal])
    read.push(`${state.replace(/\{.*/s, "")} ${/\{.*/s.exec(state)?.[0].slice(0, 120) ?? "empty"} -> ${answer!.replace(/^.*-> /, "")}`)
  }
  context.check("strength", read)
})

test("comparator: is not told when /item fills a hopper or a pot", async (context) => {
  const { scene, player, step, check } = context
  await scene.floor("stone", { size: 9 })
  await scene.place({ "3 1 0": "comparator[facing=west]" })
  const read: string[] = []
  for (const block of ["barrel", "hopper[enabled=false]", "decorated_pot", "furnace"]) {
    await player.command(setblock(block))
    await step(4)
    const slot = block === "furnace" ? 1 : 0
    read.push(...(await answers(context, [`item replace block ${AT} container.${slot} with stone 64`])))
    await step(4)
    read.push(...(await answers(context, [signal])))
  }
  check("answers", read)
})

/** `hold` of MPT only works in creative mode. */
const hand = (player: Player, item: string, count = 1): Promise<void> => player.command(`item replace entity @s weapon.mainhand with ${item} ${count}`)

async function atSign({ scene, player, step }: Pick<Context, "scene" | "player" | "step">): Promise<void> {
  await scene.floor("stone", { size: 7 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await hand(player, "oak_sign")
  await player.use("2 0 0")
  await step()
}

const FRONT = { face: "west" } as const
const front = `${get} front_text`

test("sign: who may write on it, and when", { players }, async (context) => {
  const { players: { Alice, Bob }, step, check } = context
  await atSign(context)
  const read: string[] = []
  const written = async (what: string): Promise<void> => {
    await step()
    read.push(`${what}: ${(await answers(context, [`${front}.messages`]))[0]!.replace(/^.*-> /, "")}`)
  }
  await Bob.write(POS, ["bob"])
  await written("another player, while the first has the editor")
  await Alice.write(POS, ["one", "§ctwo", "", "x".repeat(60)])
  await written("the player who placed it")
  await Alice.write(POS, ["late"])
  await written("the same again without a new click")
  await hand(Alice, "air")
  await Alice.use(POS, FRONT)
  await step()
  await Alice.write(POS, ["again"])
  await written("after a click")
  await Alice.use(POS, FRONT)
  await step()
  await Alice.write(POS, ["wrong side"], { back: true })
  await written("after a click, the back")
  await Alice.command(`data merge block ${AT} {is_waxed:1b}`)
  await Alice.write(POS, ["waxed"])
  await written("waxed since the click")
  read.push(...(await answers(context, [get])))
  check("written", read)
})

test("sign: dye, glow, ink and wax", async (context) => {
  const { player, step, check } = context
  await atSign(context)
  const read: string[] = []
  const use = async (item: string, times = 1): Promise<void> => {
    await hand(player, item, 5)
    for (let time = 0; time < times; time++) await player.use(POS, FRONT)
    await step()
    const [text, waxed] = await answers(context, [front, `${get} is_waxed`])
    read.push(`${item}: ${[text!, waxed!].map((answer) => answer.replace(/^.*-> /, "")).join(", ")}, left ${player.inventory["hotbar.0"] ?? "nothing"}`)
  }
  await use("red_dye")
  await player.write(POS, ["text"])
  for (const item of ["red_dye", "red_dye", "glow_ink_sac", "glow_ink_sac", "ink_sac", "ink_sac", "stick", "honeycomb", "honeycomb", "blue_dye"]) await use(item)
  check("after each", read)
})

const CLICK = "{messages:[{text:run,click_event:{action:run_command,command:'setblock ~ ~1 ~ gold_block'}},'','','']}"

test("sign: commands in the text", async (context) => {
  const { player, step, check } = context
  await atSign(context)
  await hand(player, "air")
  await player.command(setblock(`oak_sign{front_text:${CLICK}}`))
  const clicked = async (): Promise<string[]> => {
    const before = player.messageKeys().length
    await player.use(POS, FRONT)
    await step(2)
    const heard = player.messageKeys().slice(before)
    return [...heard, ...(await answers(context, ["execute if block 3 66 1 gold_block"]))]
  }
  const refused = await clicked()
  await player.command(`data merge block ${AT} {allow_op_features:1b}`)
  await step()
  check("after a click", { refused, allowed: await clicked() })
})

async function handing({ scene, player }: Pick<Context, "scene" | "player">, block: string, under = "stone"): Promise<void> {
  await scene.floor("stone", { size: 7 })
  await scene.place({ [POS]: block, "2 0 0": under })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
}

interface Turn {
  item?: string
  count?: number
  face?: "west" | "up"
  at?: string
}

/** Uses things on the block one after the other. Tells what the block has then and what is left in the hand. */
async function useAll(context: Context, turns: readonly Turn[], path = ""): Promise<string[]> {
  const { player, step } = context
  const read: string[] = []
  for (const { item, count, face = "west", at } of turns) {
    if (item) await player.command(`item replace entity @s weapon.mainhand with ${item} ${count ?? 1}`)
    await player.use(POS, { face, ...(at && { at }) })
    await step()
    const [data] = await answers(context, [`${get}${path && ` ${path}`}`])
    read.push(`${item ?? "the same"} ${at ?? ""}: ${data!.replace(/^.*-> /, "")}, hand ${player.inventory["hotbar.0"] ?? "nothing"}`)
  }
  return read
}

test("jukebox: a disc goes in and comes out again", async (context) => {
  await handing(context, "jukebox")
  const turns = await useAll(context, [{ item: "stick" }, { item: "music_disc_cat" }, { item: "stick" }, { item: "music_disc_cat" }], "RecordItem")
  await context.step(2)
  context.check("turns", turns)
  context.check("on the ground", itemsOf(context.player))
})

test("decorated pot: takes one item after the other", async (context) => {
  await handing(context, "decorated_pot")
  context.check("turns", await useAll(context, [{ item: "stick", count: 3 }, {}, { item: "stone" }, { item: "air" }, { item: "stick[custom_name=X]" }], "item"))
  context.check("sounds", context.player.saw("sound").map(({ tick, sound, pitch }) => ({ tick, sound, pitch })))
})

test("chiseled bookshelf: six cells for books", async (context) => {
  await handing(context, "chiseled_bookshelf[facing=west]")
  const cells = ["0 0.75 0.15", "0 0.75 0.5", "0 0.75 0.85", "0 0.25 0.15", "0 0.25 0.5", "0 0.25 0.85"]
  const turns: Turn[] = [{ item: "book", count: 9, at: cells[0]! }, ...cells.slice(1).map((at) => ({ at })), { at: cells[2]! }, { item: "air", at: cells[2]! }, { item: "stick", at: cells[2]! }, { item: "enchanted_book", at: cells[2]! }, { item: "air", at: cells[4]! }, { at: "0.5 1 0.5", face: "up" }]
  context.check("turns", await useAll(context, turns))
})

test("shelf: swaps with the hand", async (context) => {
  await handing(context, "oak_shelf[facing=west]")
  const cells = ["0 0.5 0.15", "0 0.5 0.5", "0 0.5 0.85"]
  context.check("turns", await useAll(context, [{ item: "stone", count: 20, at: cells[0]! }, { item: "stick", count: 3, at: cells[0]! }, { at: cells[1]! }, { at: cells[2]! }, { at: cells[1]! }, { item: "bread", count: 7, at: cells[1]! }], "Items"))
})

test("shelf: with power it swaps with the hotbar", async (context) => {
  const { player, step, check } = context
  await handing(context, "oak_shelf[facing=west,powered=true]", "redstone_block")
  for (let slot = 0; slot < 9; slot++) await player.give(["stone", "dirt", "sand"][slot % 3]!, slot + 1, { slot: `hotbar.${slot}` })
  await player.use(POS, { face: "west", at: "0 0.5 0.5" })
  await step()
  check("hotbar", player.inventory)
  check("shelf", await answers(context, [`${get} Items`]))
})

test("campfire: takes four pieces of food", async (context) => {
  await handing(context, "campfire[lit=true]")
  context.check("turns", await useAll(context, [{ item: "stick" }, { item: "beef", count: 6 }, {}, {}, {}, {}].map((turn) => ({ ...turn, face: "up" as const, at: "0.5 0.4 0.5" })), "Items"))
})

test("lectern: takes one book", async (context) => {
  await handing(context, "lectern[facing=west]")
  context.check("turns", await useAll(context, [{ item: "stick" }, { item: "writable_book[writable_book_content={pages:[a,b]}]" }]))
})

test("loot: made when somebody opens the chest or a slot is touched", async (context) => {
  const chest = setblock('chest[facing=west]{LootTable:"minecraft:chests/simple_dungeon",LootTableSeed:5L}')
  await handing(context, "stone")
  const { player, step, check } = context
  const read = await answers(context, [chest, get, "gamemode spectator"])
  await player.use(POS, FRONT)
  await step()
  read.push(...(await answers(context, [get, "gamemode survival"])))
  await player.moveTo("0.5 1 0.5", { ground: true })
  const opened = await player.open(POS)
  await opened.close()
  read.push(...(await answers(context, [get, chest, `item replace block ${AT} container.0 with stick`, get, setblock('chest{LootTable:"a:b"}'), `item replace block ${AT} container.0 with stick`, get])))
  check("answers", read)
})

test("lock: a chest opens only with the right thing in the hand", async (context) => {
  const { player, step, check } = context
  await handing(context, "stone")
  await player.command(setblock('chest[facing=west]{lock:{items:"minecraft:stick",components:{"minecraft:custom_name":Key}},CustomName:Safe}'))
  const opened: Record<string, string> = {}
  for (const [mode, item] of [["survival", "air"], ["survival", "stick"], ["creative", "air"], ["survival", "stick[custom_name=Key]"]] as const) {
    const before = player.messageKeys().length
    await player.command(`gamemode ${mode}`)
    await player.command(`item replace entity @s weapon.mainhand with ${item}`)
    await step()
    await player.use(POS, FRONT)
    await step()
    opened[`${mode} ${item}`] = player.window()?.title ?? player.messageKeys().slice(before).at(-1) ?? "nothing"
  }
  check("opened", opened)
})
