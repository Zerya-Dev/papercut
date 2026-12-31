import { test, type Context } from "mpt"
import { answers } from "./data/answers.ts"

const KEY = "mpt:rules"
const modify = (text: string): string => `data modify storage ${KEY} ${text}`
const get = `data get storage ${KEY}`

/** Each change starts from the same data. */
const eachFrom = (start: string, changes: readonly string[]): string[] =>
  changes.flatMap((change) => [...["a", "s", "o", "l", "m", "e", "i", "y", "g", "n"].map((name) => `data remove storage ${KEY} ${name}`), `data merge storage ${KEY} ${start}`, change, get])
const isAsked = (line: string): boolean => !line.startsWith(`data remove storage ${KEY} `) && !line.startsWith("data merge storage")

const START = "{n:1,s:hello,o:{a:1,b:[{k:1},{k:2}]},l:[1,2,3],m:[{k:1},{k:2},{k:1}],e:[],i:[I;1,2,3],y:[B;],g:[2.5d,1b,3L]}"

async function afterEach(context: Context, changes: readonly string[]): Promise<void> {
  context.check("answers", (await answers(context, eachFrom(START, changes))).filter(isAsked))
}

test("storage: set makes what is missing", async (context) => {
  await afterEach(context, ["n.x set value 1", "s[0] set value 1", "o[0] set value 1", "o[] set value 1", "a.b[{c:1}].d[0].x set value 1", "a.b[{c:1}].d[].x set value 1", "a{b:1} set value {c:1}", "a{b:1} set value 5", "a{b:1}.c set value 5",
    "o{a:1} set value 5", "o{a:2} set value 5", "o{a:2}.c set value 5", "n{} set value 5", "m[{k:1}] set value 5", "m[{k:3}] set value 5",
  ].map(modify))
})

test("storage: set in lists and arrays", async (context) => {
  await afterEach(context, [
    "m[{k:3}] set value {k:3}", "m[{}] set value 5", "l[{k:3}] set value 5", "e[{k:3}] set value 5",
    "a[{k:3}] set value 5", "e[] set value 5", "l[] set value 2", "l[0] set value 1", "l[-1] set value x", "l[3] set value 1", "l[-4] set value 1", "i[0] set value 5", "i[0] set value 5b", "i[0] set value 5L", "i[0] set value 5.7d", "i[0] set value x",
    "i[] set value 5", "i[] set value x", "y[] set value 300", "i[{k:1}] set value 5",
  ].map(modify))
})

test("storage: append, prepend and insert", async (context) => {
  await afterEach(context, [
    "a.b append value 1", "a[] append value 1", "a[0] append value 1", "l[0] append value 1", "m[] append value 1", "a insert 0 value 1", "a insert 1 value 1",
    "a insert -1 value 1", "a insert -2 value 1", "l insert -4 value 0", "l insert -5 value 0", "l insert 3 value 0", "y append value 300", "i append value 5L", "i append value 5.7d", "i append value {}", "i append value [1]",
    `l insert 1 from storage ${KEY} m[].k`, `l insert -2 from storage ${KEY} m[].k`, `i append from storage ${KEY} g[]`,
  ].map(modify))
})

test("storage: merge, strings and other places", async (context) => {
  await afterEach(context, [
    "a merge value {x:1}", "m[] merge value {k:1}", "m[{k:3}] merge value {x:1}", "a[] merge value {x:1}", "l merge value {x:1}",
    `o merge from storage ${KEY}`, `o merge from storage ${KEY} o.b[]`, `o merge from storage ${KEY} l`, "o merge value {a:{b:1}}", "o merge value {b:{c:1}}", "o merge value {}", "o set value {a:1,b:[{k:1},{k:2}]}", `a set from storage ${KEY}`, `a set from storage ${KEY} l[]`, `l[0] set from storage ${KEY} l`,
  ].map(modify))
})

test("storage: parts of strings", async (context) => {
  await afterEach(context, [
    `a set string storage ${KEY}`, ...["n", "g[0]", "g[1]", "g[2]", "l", "l[]", "s -1", "s 0 -1", "s 5", "s 6", "s 0 0", "s -6", "s 2 -4", "n 0 1"].map((text) => `a set string storage ${KEY} ${text}`), `l append string storage ${KEY} m[].k`,
  ].map(modify))
})

test("storage: what remove takes away", async (context) => {
  const paths = ["l[0]", "l[-1]", "l[3]", "i[1]", "i[]", "m[{k:1}]", "m[{}]", "m[{k:3}]", "m[].k", "o{a:1}", "o{a:2}", "o{a:1}.a", "e[]", "n.x", "a.b"]
  const read = await answers(context, paths.flatMap((path) => eachFrom(START, [`data remove storage ${KEY} ${path}`])))
  context.check("answers", read.filter((_line, index) => index % 13 >= 11))
})

test("storage: what a path finds", async (context) => {
  const start = `data merge storage ${KEY} {n:1,s:hello,o:{a:1,b:[{k:1},{k:2}]},l:[1,2,3],m:[{k:1},{k:2},{k:1}],e:[],i:[I;1,2,3],y:[B;],g:[2.5d,1b,3L]}`
  const paths = ["l[]", "e[]", "i[]", "i[2]", "i[3]", "m[{k:1}]", "m[{k:2}]", "m[{k:2b}]", "m[{}]", "l[{}]", "i[{}]", "o{}", "o{}.a", "l{}", "n{}", "{}", "{o:{}}", "{o:{b:[{k:2}]}}.n", "{o:{b:[{k:2},{k:2}]}}.n", "{o:{b:[{k:2},{k:2},{k:2}]}}.n", "{o:{b:[]}}.n", "{e:[]}.n", "{l:[1]}.n", "{i:[I;1]}.n", "{i:[I;1,2,3]}.n", "{l:[1,1,1,1]}.n", "s.x", "s[0]"]
  const scales = ["n 1000000", "n 0.001", "n 3000000000", "n -3000000000", "l 1", "n 1.005", "n 0.125", "n 0.135", "n 1e3", "g[0] 1", "g[1] 1", "s"].map((text) => `data get storage ${KEY} ${text}`)
  const counts = ["l[]", "m[{k:1}]", "e[]", "nothing", "l"].map((path) => `execute if data storage ${KEY} ${path}`)
  context.check("answers", await answers(context, [start, ...paths.map((path) => `data get storage ${KEY} ${path}`), ...scales, ...counts, `execute if data storage mpt:none x`, "data get storage mpt:none"]))
})

test("storage: paths and data with mistakes", async (context) => {
  const paths = [
    "a:b", '"a b"', "'a b'", 'a"b', '"a', '"', "..", "a..b", "[]", "[0]", "a{}", "a[ 0 ]", "a[0 ]", "a[{b:1}", "a[{b:1", "a[{b:1}x", "a[0].", "a[]b", "a{b:1}c", "a{b:1}[0]", "a.{b:1}", "{a:1}{b:1}", "{a:1}[0]", '""', "a[0][1]", "a[][{b:1}]", "a[{b:1} ]", "a[{b:1}]{c:1}", "a[-]",
    "a[1.5]", "a[99999999999]", "a[", "a[]", "a{", "a{b:1", "a]", "a}", "]", "a.", "a[0", "a[-", "a.[0]", "a.[]", "{", "a\\b",
  ]
  const values = [
    "{", "{a", "{a:", "{a:}", "{a:1", "{a:1,", "{a:1,}", "{a:1,,}", "{,}", "{:1}", "{a:[1,2", "{a:[1 2]}", '{a:"x}', "[1]", "5", "x",
    "{a:1}}", "{a:1} b", "{a:x:y}", "{a:1__0}", "{a:_1}", "{a:$}", "{a b:1}", "{ a : 1 }", "{'a':1}", "{a.b:1}", "{a+:1}",
  ]
  context.check("paths", await answers(context, paths.map((path) => `data get storage mpt:none ${path}`)))
  context.check("data", await answers(context, values.map((value) => `data merge storage mpt:none ${value}`)))
  context.check("values", await answers(context, ["", "{", "x", "[1", "[x]y", "x y", "'", '"a"b', ",", "}"].map((value) => `data modify storage mpt:none a set value ${value}`)))
  context.check("forms", await answers(context, ["data", "data get", "data get storage", "data get storage x y 1 2", "data get block 1 2", "data get storage X", "data modify storage a:b c", "data modify storage a:b c set", "data modify storage a:b c set value", "data modify storage a:b c insert x value 1", "data remove storage a:b", "data get entity @e"]))
})

test("data of players", async (context) => {
  context.check("answers", await answers(context, ["data merge entity @s {}", "data get entity @s Health", "data get entity @s XpLevel 2", "data remove entity @s Health"]))
})

test("data of entities: what /data get reads", async (context) => {
  const { player, step, check } = context
  await context.scene.floor("stone", { size: 7 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  const one = (type: string): string => `data get entity @e[type=${type},limit=1]`
  await answers(context, [
    "summon cow 3.5 1 3.5 {NoAI:1b}", "summon zombie -2.5 1 3.5 {NoAI:1b}", "summon sheep 2.5 1 -2.5 {NoAI:1b,Color:14b}", "summon chicken -2.5 1 -2.5 {NoAI:1b,IsChickenJockey:1b}",
    "summon item 2.5 1 2.5 {Item:{id:stone,count:2},PickupDelay:32767}", "give @s stick 2",
  ])
  await step(20)
  check("paths", await answers(context, [
    ...["Health", "Health 2", "Age", "variant", "attributes[0].base", "attributes[0].base 100", "Pos", "NoAI", "Brain", "id", "nothing"].map((path) => `${one("cow")} ${path}`),
    ...["IsBaby", "DrownedConversionTime", "CanBreakDoors"].map((path) => `${one("zombie")} ${path}`),
    `${one("sheep")} Color`, `${one("sheep")} Sheared`, `${one("chicken")} IsChickenJockey`,
    ...["Item", "Item.count", "PickupDelay"].map((path) => `${one("item")} ${path}`),
    ...["SelectedItem", "Inventory[0].count", "Dimension", "XpLevel"].map((path) => `data get entity @s ${path}`),
    "data modify storage mpt:rules copy set from entity @e[type=sheep,limit=1] Color", "data get storage mpt:rules copy",
    "data get entity @e[type=creeper,limit=1]", "data get entity @e[type=!player]",
  ], true))
})

test("data of entities: what a spawn egg puts over the mob", async (context) => {
  const { player, step, check } = context
  await context.scene.floor("stone", { size: 7 })
  await player.command("gamemode survival")
  await player.moveTo("0.5 1 0.5", { ground: true })
  await player.command('give @s cow_spawn_egg[custom_name="Bela",entity_data={id:"minecraft:cow",variant:"cold",Age:-24000,NoAI:1b}]')
  await step()
  await player.use("2 0 2", { face: "up" })
  await step()
  check("cow", await answers(context, ["variant", "Age", "CustomName", "Pos", "Health"].map((path) => `data get entity @e[type=cow,limit=1] ${path}`), true))
  check("left", await answers(context, ["data get entity @s Inventory"], true))
})
