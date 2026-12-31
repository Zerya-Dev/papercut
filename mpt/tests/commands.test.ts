import { test, type Context } from "mpt"

/** What the player reads after each command. Every command has a tick of its own. */
async function answers({ player, step }: Context, commands: readonly string[]): Promise<Record<string, string>> {
  const read: Record<string, string> = {}
  for (const command of commands) {
    const before = player.messageKeys().length
    await player.command(command, { mayBeUnknown: true })
    await step()
    read[command] = player.messageKeys().slice(before).join(" | ") || "nothing"
  }
  return read
}

test("command: what is wrong and where", async (context) => {
  context.check("answers", await answers(context, [
    "nothing", "nothing here", "setblock", "setblock ", "setblockx", "setblock 1", "setblock 1 ", "setblock 1 100", "setblock 1 100 1", "setblock 1 100 1 ",
    "setblock 1  100 1 stone", "setblock a 100 1 stone", "setblock 1 100 b stone", "setblock 1.5 100 1 stone", "setblock 1 100.0 1 stone",
    "setblock ~ ~5 ~.5 stone", "setblock ~a 100 1 stone", "setblock 1- 100 1 stone", "setblock 1x 100 1 stone", "setblock - 100 1 stone",
    "setblock ^ 100 1 stone", "setblock 1 ^ 1 stone", "setblock ~ ^ ~ stone", "setblock ^ ^5 ^ stone", "setblock ^ ~5 ^ stone",
    "setblock 1 100 1 nothing", "setblock 1 100 1 Stone", "setblock 1 100 1 minecraft:nothing", "setblock 1 100 1 a:b", "setblock 1 100 1 stone:",
    "setblock 1 100 1 :stone", "setblock 1 100 1 #planks", "setblock 1 100 1 stone[", "setblock 1 100 1 stone]", "setblock 1 100 1 stone[]",
    "setblock 1 100 1 stone[lit=true]", "setblock 1 100 1 lever[", "setblock 1 100 1 lever[face", "setblock 1 100 1 lever[face=", "setblock 1 100 1 lever[face=roof]",
    "setblock 1 100 1 lever[face=floor", "setblock 1 100 1 lever[face=floor,", "setblock 1 100 1 lever[face=floor,]", "setblock 1 100 1 lever[face=floor,face=wall]",
    "setblock 1 100 1 lever[ face = floor , facing = north ]", "setblock 1 100 1 lever[face=floor]x", "setblock 1 100 1 lever[face=floor] x",
    "setblock 1 100 1 stone soon", "setblock 1 100 1 stone keep ", "setblock 1 100 1 stone keep more",
    "setblock 1 100 1 glass  ", "setblock 1 9000 1 stone", "setblock 1 100 1 dirt", "setblock 1 100 1 dirt",
    " setblock 1 100 1 stone", "minecraft:setblock 1 100 1 stone", "SETBLOCK 1 100 1 stone",
  ]))
})

test("command: teleports and what they say", async (context) => {
  context.check("answers", await answers(context, [
    "tp", "tp ", "tp 1", "tp 1 70", "tp 10 70 -20.5", "tp 10 70 10 ", "tp @s", "tp @s 1", "tp @s 1 70", "tp @s 1 70 1", "tp @s 1 70 1 45", "tp @s 1 70 1 45 ", "tp @s 1 70 1 45 10",
    "tp @s 1 70 1 45 10 5", "tp @s 1 70 1 facing", "tp @s 1 70 1 facing 5 70 5", "tp @s 1 70 1 facing 5 70", "tp @s 1 70 1 facing entity", "tp @s 1 70 1 facing entity @s",
    "tp @s 1 70 1 facing entity @s eyes", "tp @s 1 70 1 facing entity @s nose", "tp 1 70 1 45 10", "tp @s ~ ~1 ~-0.25 270 0", "tp @s ~ ~ ~ ~10 ~-5",
    "tp @s ~ ~ ~ ~ x", "tp @s ~ ~ ~ ^ ^", "tp @s ^ ^ ^1", "tp ^ ^1 ^", "tp @s ^1 ~ ~", "tp @s 0.5 70 -0", "tp @s 1.0 70 1.",
    "tp Nobody", "tp Nobody 1 70 1", "tp @s Nobody", "tp Tester Tester", "tp @a", "tp @a 1 70 1", "tp @e 1 70 1", "tp @s @a", "tp @s @s @s",
    "execute run tp @s 1 70 1 45", "execute run tp @s 1 70 1 45 10 5", "execute run tp @s 1 70 1 facing 5 70", "execute run tp @s 1 70 1 facing entity @s nose", "execute run tp 1 70 1 45 10", "execute run tp @s ~ ~ ~ ~ x", "execute run tp @s ~ ~ ~ ^ ^", "execute run tp @s ^1 ~ ~",
    "execute run tp @a", "execute run tp @s @a", "execute run tp @s @s @s", "execute run tp a b c d", "execute run tp a_very_long_name_for_a_player", "execute run tp @x", "execute run tp @x 1 2 3", "execute run tp @s @x", "execute run tp ", "execute run tp @s ", "execute run teleport ",
    "execute rotated 0 12 run tp @s ^ ^ ^1", "execute rotated 12 0 run tp @s ^ ^ ^1", "execute rotated -12 0 run tp @s ^ ^ ^1", "execute rotated 12 -12 run tp @s ^1 ^2 ^3", "execute rotated 0 0 run tp @s ^1 ^ ^", "execute rotated 123.4 56.7 run tp @s ^ ^1 ^", "execute rotated 0 90 run tp @s ^ ^1 ^1",
    "tp 1 40000000 1", "tp 1 70 30000001", "tp -30000000 70 1", "tp @s 1 70 1 720 100", "tp @s 1 70 1 -200.5 -100", "teleport @s 1 70 1", "teleport", "tp a b c d", "tp a_very_long_name_for_a_player",
  ]))
})

test("command: what is wrong in a selector", async (context) => {
  const wrong = [
    "@", "@x", "@ss", "@s[", "@s[a", "@s[a=1]", "@s[a]", "@s[name", "@s[name=", "@s[name='Tes", "@s[name=a b]", "@s[name=a,name=b]", "@s[name=!a,name=b]", "@s[name=a,name=!b]", "@s[name=Tester", "@s[name=Tester,", "@s[name=Tester;", "@s[]x",
    "@s[,]", "@s[name=a,,]", "@s[Name=a]", "@s[ name = a", "@s[distance=5..1]", "@s[distance=-1]", "@s[distance=-1..1]", "@s[distance=..]", "@s[distance=]", "@s[distance=a]", "@s[distance=1.5.5]", "@s[distance=1..2..3]", "@s[distance=1,distance=1]", "@s[limit=1]",
    "@e[limit=0]", "@e[limit=-1]", "@e[limit=a]", "@e[limit=]", "@e[limit=1.5]", "@e[limit=1,limit=1]", "@e[sort=wrong]", "@e[sort=]", "@s[sort=nearest]", "@e[sort=nearest,sort=nearest]", "@a[gamemode=wrong]", "@a[gamemode=]", "@a[gamemode=creative,gamemode=creative]",
    "@a[gamemode=creative,gamemode=!creative]", "@a[gamemode=!creative,gamemode=creative]", "@e[type=wrong]", "@e[type=]", "@e[type=!wrong]", "@e[type=player,type=player]", "@e[type=!cow,type=player]", "@e[type=player,type=!cow]", "@e[type=Player]", "@s[x=0,x=0]", "@s[x=a]", "@s[x=]", "@s[dx=1,dx=1]",
    "@s[x=~1]", "a_very_long_name_for_a_player", "sixteen_letters_", "seventeen_letters", "", "Tester[name=a]", "Tester[", "a.b", "\"Tester\"", "0-0-0-0-1", "00000000-0000-0000-0000-00000000000g",
  ]
  context.check("answers", await answers(context, wrong.flatMap((text) => [`execute as ${text}`, `execute as ${text} run tp @s ~ ~ ~`])))
  context.check("players only", await answers(context, ["@e", "@n", "@s", "@e[type=player]", "@e[type=!cow]", "@e[type=cow]", "@a[name=Nobody]", "Nobody", "@e[gamemode=creative]", "@e[limit=1]", "0-0-0-0-1"].map((text) => `gamemode creative ${text}`)))
  context.check("one only", await answers(context, ["@e", "@a", "@s", "@p", "@n", "@r", "@p[limit=2]", "@e[limit=1]", "@a[limit=2]", "@a[limit=1,name=Nobody]", "Nobody"].map((text) => `execute run tp @s ${text}`)))
})

test("command: whom a selector finds", async (context) => {
  await context.server.visit(["Guest"])
  await context.player.command("tp @s 0 70 0")
  await context.player.command("tp Guest 10 70 0")
  await context.step()
  const found = [
    "@s", "@p", "@a", "@e", "@n", "@s[]", "@s[ ]", "@s[name=]", "@a[name=Tester]", "@a[name=!Tester]", "@a[name=\"Tester\"]", "@a[name='Tester']", "@a[name=!A,name=!B]", "@a[name=Tester,]", "@a[ name = Tester , distance = ..5 ]", "@a[name=tester]",
    "@a[distance=0]", "@a[distance=1..]", "@a[distance=..1]", "@a[distance=10]", "@a[distance=9.5..10.5]", "@a[x=10,distance=..1]", "@a[x=10.5,distance=..1]", "@a[x=10,y=70,z=0,distance=..1]", "@p[x=10]", "@p[limit=2]", "@p[limit=2,x=20]", "@a[limit=1]", "@a[limit=1,sort=nearest]", "@a[limit=1,sort=furthest]", "@e[limit=1,sort=furthest]", "@a[sort=nearest,x=20]",
    "@a[sort=arbitrary]", "@a[gamemode=creative]", "@a[gamemode=!creative]", "@a[gamemode=!survival,gamemode=!adventure]", "@e[type=player]", "@e[type=minecraft:player]", "@e[type=!player]", "@e[type=cow]", "@e[type=!cow,type=!pig]", "@a[type=player]", "@p[type=player]", "@s[type=player]", "@e[type=#skeletons]", "@e[type=!#skeletons]", "@e[type=#wrong]", "@e[type=!#wrong]",
    "@a[x=0]", "@a[dx=5]", "@a[dx=9]", "@a[dx=8.6]", "@a[dx=8.9]", "@a[x=0,dx=0]", "@a[x=1,dx=0]", "@a[x=9,dx=0]", "@a[x=9,dx=0,dy=0,dz=0]", "@a[x=9,dz=1]", "@a[x=20,dx=-10]", "@a[x=20,dx=-8]", "@a[y=60,dy=9]", "@a[y=60,dy=8]", "@a[y=71,dy=0]", "@a[y=72,dy=0]", "@a[x=-100,y=-100,z=-100,dx=300,dy=300,dz=300]", "@a[x=1000,dx=1]",
    "@a[tag=a]", "@a[tag=!a]", "@a[tag=]", "@a[tag=!]", "@a[tag=!a,tag=!b]", "Tester", "Guest", "tester", "@e[name=Guest,limit=1]",
  ]
  context.check("found", await answers(context, found.map((text) => `execute at ${text} run setblock ~ 0 ~ stone replace`).flatMap((command) => [command, "fill 0 0 0 10 0 0 air"])))
})

test("command: execute changes who runs it and where", async (context) => {
  await context.server.visit(["Guest"])
  const { player, step, check } = context
  await player.command("tp @s 100 70 100 0 0")
  await step()
  check("answers", await answers(context, [
    "execute", "execute ", "execute run", "execute run ", "execute run nothing", "execute nothing", "execute as", "execute as @s", "execute as @s ", "execute as @s at", "execute as @s run", "execute as @s run setblock 1 100",
    "execute run execute run setblock 1 100 1 dirt", "execute positioned 5 100 5 run setblock ~ ~ ~ stone", "execute positioned 5 100 5 run setblock ~ ~ ~", "execute if block 5 100 5 stone",
    "execute unless block 5 100 5 stone", "execute if block 5 100 5 stone run setblock 6 100 5 stone", "execute if block 5 100 5 dirt run setblock 7 100 5 stone", "execute if block 5 100 5 stone ", "execute if block 5 100 5 stone x",
    "execute if", "execute if block", "execute if block 5 100 5", "execute if block 5 100 5 #planks", "execute if block 5 100 5 #wrong", "execute if block 5 100 5 stone[a=b]", "execute if block 5 100 5 #planks[a=b]", "execute if entity @s", "execute if entity @a", "execute unless entity @s", "execute if entity Nobody",
    "execute positioned 0 0 0 if entity @s[distance=..5]", "execute positioned as @s if entity @s[distance=..5]", "execute at @s positioned ~ ~5 ~ run tp @s ~ ~ ~", "execute rotated 90 0 run tp @s ^ ^ ^5", "execute rotated as @s run tp @s ^ ^ ^5",
    "execute as @s run tp @s ~ ~ ~", "execute positioned 100 70 100 run tp @s ~ ~ ~", "execute as @a run setblock 20 100 20 stone", "execute as @a run setblock 20 100 20 stone", "execute at @a run setblock ~ 100 ~ glass", 
    "execute as Nobody run setblock 20 100 21 stone", "execute as @a if block 20 100 22 air run setblock 20 100 22 stone", "execute in overworld run setblock 20 100 23 stone", 
    "execute if entity @s if block 5 100 5 stone if entity @a", "execute as @a if entity @s", "execute as @a unless entity @s", "execute positioned 1 2 run setblock 1 100 1 stone",
    "execute as @s run setblock 20 100 20 stone", "execute at @s run setblock 20 100 20 stone", "execute positioned as @s run setblock 20 100 20 stone", "execute rotated as @s run setblock 20 100 20 stone", "execute if entity @a run setblock 20 100 20 stone", "execute run setblock 20 100 20 stone", "execute as @s run setblock 1 9000 1 stone", "execute as @s if block 1 9000 1 stone", "execute if block 1 9000 1 stone",
    "execute as @a run tp @s ~ ~ ~", "execute as @a at @s run tp @s ~ ~1 ~", "execute as @a run gamemode creative", "execute as @s run time query time", "execute if", "execute if ", "execute if x", "execute if block x", "execute as @s positioned", "execute positioned x", "execute positioned as x x", "execute as Nobody if entity @s", "execute align", "execute align x", "execute align xx run tp @s ~ ~ ~", "execute align q run tp @s ~ ~ ~", "execute align xzy run tp @s ~ ~ ~", "execute anchored nose run tp @s ~ ~ ~",
    "execute anchored eyes positioned ^ ^ ^1 run tp @s ~ ~ ~", "execute anchored eyes positioned ~ ~ ~ run tp @s ^ ^ ^", "execute anchored eyes positioned as @s run tp @s ^ ^ ^",
    "execute positioned ~ ~ ~5 positioned ~ ~ ~5 run setblock ~ 100 ~ dirt", "execute align xz run tp @s ~ ~ ~", "execute anchored eyes run tp @s ^ ^ ^", "execute facing 0 70 0 run tp @s ^ ^ ^1", "execute as @s as @s run setblock 1 100 1 nothing",
  ]))
})

test("command: fill, gamemode and time", async (context) => {
  context.check("answers", await answers(context, [
    "fill 0 90 0 3 90 3 stone", "fill 0 90 0 3 90 3 stone", "fill 0 90 0 3 90 3 dirt keep", "fill 0 90 0 1 91 0 dirt keep", "fill 0 90 0 3 90 3 glass replace dirt", "fill 0 90 0 3 90 3 glass replace", "fill 0 90 0 3 90 3 dirt replace #wrong", "fill 0 90 0 3 90 3 dirt replace wrong", "fill 0 90 0 3 90 3 dirt replace glass soon", "fill 0 90 0 3 90 3 dirt replace glass keep",
    "fill 0 90 0 3 90 3 dirt destroy", "fill -20 70 -20 20 100 20 stone", "fill 0 90 0 0 9000 0 stone", "fill 0 90 0 3 90", "fill 0 90 0 3 90 3", "fill 0 90 0 3 90 3 stone x", "fill 0 90 0 3 90 3 air",
    "gamemode", "gamemode ", "gamemode wrong", "gamemode survivals @s", "gamemode spectator", "gamemode spectator", "gamemode creative Tester", "gamemode creative Tester x",
    "time", "time set", "time set x", "time set x y", "time set 5x", "time set 5", "time set -5", "time set 1.5d", "time set 1d", "time set 1s", "time set 20t", "time set 1D", "time set day", "time set day", "time set minecraft:noon", "time set a:b", "time set 99999999999", "time set 0", "time set 0", "time add", "time add 5", "time add -5", "time add -99999999d", "time add x", "time add 5 5", "time query time", "time query", "time query gametime x", "time wrong", "time set Day", "time set 1.5", "time set .5s", "time set 5 5", "time set day 5",
  ]))
})

test("command: execute turns to a place", async (context) => {
  context.check("answers", await answers(context, [
    "execute positioned 0 70 0 facing 10 80 10 run tp @s ~ ~ ~ ~ ~", "execute positioned 0 70 0 facing entity @s eyes run tp @s ~ ~ ~ ~ ~", "execute positioned 0 70 0 facing entity @s feet run tp @s ~ ~ ~ ~ ~", "execute positioned 0 70 0 anchored eyes facing 0 71.62 5 run tp @s ~ ~ ~ ~ ~",
    "execute positioned 0 70 0 facing entity @a eyes run setblock 0 0 0 stone", "execute positioned 0 70 0 facing entity @a eyes run setblock 0 0 0 stone", "execute positioned 0 70 0 facing 0 90 0 run tp @s ~ ~ ~ ~ ~", "execute positioned 0 70 0 facing 0 70 0 run tp @s ~ ~ ~ ~ ~",
  ]))
})

test("command: more ways to be wrong", async (context) => {
  context.check("answers", await answers(context, [
    "execute run setblock ^ 100 1 stone", "execute run setblock ^1 ^ 1 stone", "execute run setblock 1  1 glass", "execute positioned 0 70 0 run tp @s ~  ~", "execute rotated 45", "execute rotated 45 ", "execute rotated 45 x", "execute rotated ^ ^", "execute rotated 45  run tp @s ~ ~ ~ ~ ~",
    "execute positioned 1 2 ", "execute positioned ^ ^ ", "execute positioned ^ ^ 1 run tp @s ~ ~ ~", "execute positioned ^a ^ ^ run tp @s ~ ~ ~", "time add 5x", "execute run time add 5x", "execute run time add 5t5", "time add 0.5", "time add 0.4", "time add 100000d",
    "execute if block 0 0 0 air run setblock 0 0 0 air", "execute if entity @s run setblock 0 0 0 air", "execute unless entity Nobody run setblock 0 0 0 air", "execute positioned 0 0 0 run setblock 0 0 0 air", "execute in overworld run setblock 0 0 0 air", "execute align x run setblock 0 0 0 air", "execute anchored eyes run setblock 0 0 0 air", "execute facing 0 0 0 run setblock 0 0 0 air", "execute rotated 0 0 run setblock 0 0 0 air",
    "execute run setblock 1 100 1 lever[face=floor;", "execute run setblock 1 100 1 lever[face=floor facing=north]", "execute run setblock 1 100 1 lever[,]", "execute run setblock 1 100 1 lever[\"face\"=\"floor\"]", "execute run setblock 1 100 1 a:b:c", "execute if block 0 0 0 #planks[", "execute if block 0 0 0 #planks[a", "execute if block 0 0 0 #planks[a=b,a=c]", "execute if block 0 0 0 #Planks", "execute if block 0 0 0 #",
    "execute as @s[name=\"a\\\"b\"]", "execute as @s[name=\"a\\cb\"]", "execute as \"a b\" run setblock 0 0 0 stone", "execute as 'Tester' run setblock 0 0 0 stone", "execute as @s[name =a]", "execute as @s[tag=a,tag=b,tag=!c] run setblock 0 0 0 stone", "execute as @s[distance=1..,distance=1]", "execute as @s[limit=2147483648]", "execute as @s[x=1e5]", "execute as @s[x=.5] run setblock 0 0 0 stone", "execute as @s[x=-.5] run setblock 0 0 0 stone",
    "execute if  entity @s", "execute  if entity @s", "execute if entity  @s", "execute if entity @s  run setblock 0 0 0 stone", "execute run  setblock 0 0 0 stone", "execute run setblock 0 0 0  stone", "execute run execute", "execute run execute ", "execute run execute run", "execute run execute run ", "execute run execute run tp ", "execute as @s as", "execute as @s as ", "execute as @s x", "execute as @s x y", "execute positioned as", "execute positioned as ", "execute if entity", "execute if entity ", "execute unless", "execute run tp @s ~ ~ ~ ~", "execute run tp @s ~ ~ ~ ~ ", "execute run gamemode ", "execute run gamemode creative ", "execute run reload x", "execute run time ", "execute run time set ", "execute run time add ",
  ]))
})

test("command: functions of a data pack", async (context) => {
  const { server, player, step, check } = context
  await server.visit(["Guest"])
  await player.command("tp Guest 10 70 0")
  const lines = (...text: string[]) => text.join("\n")
  await server.addPack("functions", {
    "data/f/function/one.mcfunction": lines("# a comment", "", "  time add 1  ", "time \\", "   add 10"),
    "data/f/function/empty.mcfunction": "# nothing",
    "data/f/function/caller.mcfunction": lines("time add 100", "function f:one", "time add 1000", "setblock 0 70 0 air", "tp Nobody ~ ~ ~", "time add 10000"),
    "data/f/function/slash.mcfunction": lines("time add 1", "/time add 1"),
    "data/f/function/broken.mcfunction": lines("time add 1", "no_such_command"),
    "data/f/function/calls_broken.mcfunction": lines("time add 1", "function f:broken", "time add 2"),
    "data/f/function/loop.mcfunction": lines("time add 1", "function f:loop"),
    "data/f/function/for_each.mcfunction": lines("execute as @a at @s run function f:mark", "time add 5"),
    "data/f/function/mark.mcfunction": "time add 1",
    "data/f/function/loop_for_each.mcfunction": lines("execute as @a run time add 1", "function f:loop_for_each"),
    "data/f/function/loop_for_nobody.mcfunction": lines("execute as Nobody run time add 1", "time add 1", "function f:loop_for_nobody"),
    "data/f/function/loop_failing.mcfunction": lines("tp Nobody ~ ~ ~", "time add 1", "function f:loop_failing"),
    "data/f/function/in/folder.mcfunction": "time add 7",
    "data/f/function/upper.txt": "time add 7",
    "data/f/tags/function/two.json": { values: ["f:one", "f:in/folder", "f:one"] },
    "data/f/tags/function/nested.json": { values: ["#f:two", "f:mark"] },
    "data/f/tags/function/none.json": { values: [] },
    "data/f/tags/function/with_broken.json": { values: ["f:one", "f:broken"] },
    "data/f/tags/function/with_optional.json": { values: ["f:one", { id: "f:broken", required: false }] },
  })
  await player.command("reload")
  await step()
  const reset = ["time set 0"]
  const seen: Record<string, string> = {}
  for (const name of [
    "f:one", "f:empty", "f:caller", "f:slash", "f:broken", "f:calls_broken", "f:loop", "f:loop_for_each", "f:loop_for_nobody", "f:loop_failing", "f:for_each", "f:in/folder", "f:upper", "f:nowhere", "one", "F:one", "f:one ", 
    "#f:two", "#f:nested", "#f:none", "#f:with_broken", "#f:with_optional", "#f:nowhere", "#", "", "f:", "#F", "f:one!",
  ]) {
    for (const command of reset) await player.command(command)
    await step()
    const before = player.messageKeys().length
    await player.command(`function ${name}`)
    await player.command("time query time")
    await step()
    seen[name] = player.messageKeys().slice(before).join(" | ")
  }
  for (const command of ["execute as @a run function f:one", "execute as Nobody run function f:one", "execute if entity @s run function f:nowhere", "execute run function f:nowhere", "execute if entity @s run function #f:none", `execute ${"as @a ".repeat(17)}run time add 1`, `execute ${"as @a ".repeat(16)}run time add 1`, "execute as @a run time add 1"]) {
    for (const command of reset) await player.command(command)
    await step()
    const before = player.messageKeys().length
    await player.command(command)
    await player.command("time query time")
    await step()
    const said = player.messageKeys().slice(before)
    seen[command] = said.length > 6 ? `${said.length} messages, the last ones ${said.slice(-2).join(" | ")}` : said.join(" | ")
  }
  check("answers", seen)
})

test("command: teleports that turn to something", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  const seen: Record<string, string> = {}
  for (const [index, command] of [
    "tp Guest 1 70 1 facing 5 72 9", "tp Guest 1 70 1 facing 5 70 5", "execute anchored eyes run tp Guest 1 70 1 facing 5 70 5", "tp Guest 1 70 1 facing 1 70 1", "tp Guest 1 70 1 facing 1 80 1",
    "tp Guest 1 70 1 facing entity @s", "tp Guest 1 70 1 facing entity @s eyes", "tp Guest 1 70 1 facing entity @s feet", "execute anchored eyes run tp Guest 1 70 1 facing entity @s eyes",
    "tp Guest ~ ~ ~ facing entity Guest", "execute as Guest run tp Guest 1 70 1 facing entity @s eyes", "execute at Guest run tp Guest 3 70 1 facing ~ ~ ~", "execute rotated as Guest run tp Guest 3 70 1 facing ^ ^ ^5",
  ].entries()) {
    await player.command("tp @s 4 71 -3 0 0")
    await player.command("tp Guest 9 70 9 10 20")
    await step()
    const before = player.messageKeys().length
    await player.command(command)
    await player.command("execute as Guest at @s run tp @s ^ ^ ^1")
    await step(3)
    await player.command("execute as Guest at @s run tp @s ^ ^ ^1")
    await step()
    seen[`${index} ${command}`] = player.messageKeys().slice(before).join(" | ")
  }
  check("answers", seen)
})

test("command: turns to a cow, its feet and its eyes", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  const seen: Record<string, string> = {}
  for (const command of [
    "tp Guest 1 70 1 facing entity @e[type=cow,limit=1]", "tp Guest 1 70 1 facing entity @e[type=cow,limit=1] feet", "tp Guest 1 70 1 facing entity @e[type=cow,limit=1] eyes", "execute anchored eyes run tp Guest 1 70 1 facing entity @e[type=cow,limit=1] eyes",
    "rotate Guest facing entity @e[type=cow,limit=1]", "rotate Guest facing entity @e[type=cow,limit=1] eyes", "execute as @e[type=cow] run tp Guest 1 70 1 facing entity @s eyes", "execute as @e[type=cow] run rotate Guest facing entity @s eyes",
    "execute facing entity @e[type=cow,limit=1] eyes run tp Guest ~ ~ ~ ~ ~", "execute as @e[type=cow] at @s rotated 30 10 anchored eyes run tp Guest ^ ^ ^1",
  ]) {
    // All in one tick, because cows walk and look around.
    await player.command("tp @s 4 71 -3 0 0")
    await player.command("tp Guest 9 70 9 10 20")
    await player.command("summon cow 6 70 2")
    await player.command(command)
    await player.command("execute as Guest at @s run tp @s ^ ^ ^1")
    await player.command("kill @e[type=cow]")
    const before = player.messageKeys().length
    await step()
    seen[command] = player.messageKeys().slice(before + 3, -1).join(" | ")
  }
  check("answers", seen)
})

test("command: kinds of entities in a selector", async (context) => {
  context.check("answers", await answers(context, [
    "[type=#skeletons,type=player]", "[type=!#skeletons,type=player]", "[type=player,type=!#skeletons]", "[type=player,type=#skeletons]", "[type=#skeletons,type=#skeletons]", "[type=!#skeletons,type=#skeletons]", "[type=#skeletons,type=!cow]", "[type=!cow,type=#skeletons]",
    "[type=#]", "[type=!#]", "[type=! cow]", "[type=player,type=player]", "[type=!player,type=!player]", "[type=!player,type=player]", "[type=]", "[type=!]", "[type=PLAYER]", "[type=minecraft:player]", "[type=a:player]", "[type=cow]", "[type=!cow]", "[type=item]", "[type=lightning_bolt]", "[type=#x:nowhere]", "[type=!#x:nowhere]",
  ].map((options) => `execute if entity @e${options}`)))
})

test("command: rotate", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  const seen: Record<string, string> = {}
  for (const command of [
    "rotate Guest 90 0", "rotate Guest 450 -100", "rotate Guest -190 100", "rotate Guest ~ ~", "rotate Guest ~10 ~-5", "execute rotated 45 30 run rotate Guest ~10 ~-5", "execute as Guest run rotate @s ~10 ~", "rotate Guest facing 4 80 4",
    "execute anchored eyes run rotate Guest facing 4 80 4", "rotate Guest facing entity @s", "rotate Guest facing entity @s eyes", "rotate Guest facing entity Guest", "rotate", "rotate Guest", "rotate Guest 90", "rotate Guest ^ ^", "rotate @a 0 0", "rotate Nobody 0 0", "rotate Guest facing", "rotate Guest facing 1 2",
  ]) {
    await player.command("tp @s 4 71 -3 20 10")
    await player.command("tp Guest 9 70 9 10 20")
    await step()
    const before = player.messageKeys().length
    await player.command(command, { mayBeUnknown: true })
    await player.command("execute as Guest at @s run tp @s ^ ^ ^1")
    await step(3)
    await player.command("execute as Guest at @s run tp @s ^ ^ ^1")
    await step()
    seen[command] = player.messageKeys().slice(before).join(" | ")
  }
  check("answers", seen)
})

test("command: answers that count", async (context) => {
  await context.server.visit(["Guest"])
  const counted = await answers(context, ["tp @a 1 70 1", "tp @a Tester", "gamemode spectator @a", "time query gametime"])
  // How old the world is depends on how long the visit took.
  context.check("answers", { ...counted, "time query gametime": counted["time query gametime"]!.replace(/\d+/, "N") })
})

test("command: execute inside of execute", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  await server.visit(["Third"])
  const seen: Record<string, string> = {}
  for (const command of [
    "execute as @a run execute if entity @a[x=0,y=70,z=0,distance=..2] run tp @a 100 70 0",
    "execute as @a if entity @a[x=0,y=70,z=0,distance=..2] run tp @a 100 70 0",
    "execute as @a run execute as @a if entity @a[x=0,y=70,z=0,distance=..2] run execute run tp @a 100 70 0",
    "execute as @a run execute if entity @s", "execute as @a run execute if entity @s[name=Guest]", "execute as @a run execute unless entity @s",
    "execute run execute if entity Nobody", "execute run execute run setblock 1 9000 1 stone", "execute as @a run execute run setblock 1 9000 1 stone", "execute run execute as @s run setblock 1 9000 1 stone",
  ]) {
    await player.command("tp @a 50 70 0")
    await player.command("tp Guest 0 70 0")
    await step()
    const before = player.messageKeys().length
    await player.command(command)
    await step()
    seen[command] = player.messageKeys().slice(before).join(" | ")
  }
  check("answers", seen)
})

/** Loops until vanilla stops them. The time says how often: each loop adds 10000000 to it, and what the line itself runs adds 1. */
async function countLoops({ player, server, step, check }: Context, lines: readonly string[]): Promise<void> {
  await server.visit(["Guest"])
  await server.visit(["Third"])
  const files: Record<string, string> = { "data/f/function/mark.mcfunction": "time add 1" }
  for (const [index, line] of lines.entries()) files[`data/f/function/loop${index}.mcfunction`] = `${line}\ntime add 10000000\nfunction f:loop${index}`
  await server.addPack("limits", files)
  await player.command("reload")
  await step()
  const seen: Record<string, string> = {}
  for (const [index, line] of lines.entries()) {
    await player.command("time set 0")
    await step()
    const before = player.messageKeys().length
    await player.command(`function f:loop${index}`)
    await player.command("time query time")
    await step()
    seen[line] = player.messageKeys().slice(before + 1).join(" | ")
  }
  check("answers", seen)
}

test("command: how many commands come from one, for other entities", (context) => countLoops(context, [
  "execute run time add 1", "execute run execute run time add 1", "execute as @s run time add 1", "execute as @s at @s run time add 1", "execute as @s run execute at @s run time add 1",
  "execute as @a run time add 1", "execute as @a run function f:mark", "execute as @a at @s run time add 1", "execute as @a as @a run time add 1",
]))

test("command: how many commands come from one, for places and conditions", (context) => countLoops(context, [
  "execute as Nobody run time add 1", "execute as Nobody at @s run time add 1", "execute positioned 0 70 0 align xz run time add 1", "execute if entity @s run time add 1", "execute unless entity @s run time add 1",
  "execute if entity @s", "execute as @a if entity @s", "execute as @a unless entity @s", "execute as @a run execute if entity @s",
]))

test("command: cows", async (context) => {
  const { player, step, check } = context
  await player.command("fill -8 69 -8 8 69 8 stone")
  await step()
  check("wrong", await answers(context, [
    "summon", "summon ", "summon nothing", "summon Cow", "summon cow 1", "summon cow 1 70", "summon cow 1 20000000 1", "summon a:cow", "kill Nobody", "kill @e[type=cow]", "kill @e[type=cow] x", "kill @x", "kill @e[type=wrong]",
  ]))
  await player.command("tp @s 0 70 0")
  const seen = await answers(context, [
    "summon cow 5 70 0", "execute if entity @e[type=cow]", "execute if entity @e", "summon minecraft:cow ~ ~ ~-6", "execute positioned 3 70 3 run summon cow", "execute if entity @e[type=!player]", "execute if entity @a[type=cow]", "execute if entity @e[type=!cow]", "execute if entity @e[type=cow,limit=2]", "execute if entity @e[type=cow,distance=..1]",
    "execute as @e[type=cow] if entity @s[type=cow]", "execute as @e[type=cow] if entity @s[gamemode=creative]", "execute as @n[type=cow] run tp Tester ~ ~ ~", "execute as @e[type=cow,limit=1] run gamemode creative", "execute as @e[type=cow] run setblock 0 100 0 stone",
    "gamemode creative @e[type=cow]", "gamemode creative @e[type=cow,limit=1]", "kill @e[type=cow,limit=1]", "execute if entity @e[type=cow]", "kill @e[type=cow]", "execute if entity @e[type=cow]", "kill @e[type=cow]", "summon cow 1 9000 1",
  ])
  check("answers", seen)
})

test("command: what somebody gets and what that is called", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  await player.command("gamemode survival @a")
  await step()
  check("answers", await answers(context, [
    "give", "give ", "give @s", "give @s ", "give @s stone", "give @s stone 0", "give @s stone -1", "give @s stone 1.5", "give @s stone x", "give @s stone 1x", "give @s stone 99999999999", "give @s stone 2 x", "give @s minecraft:stone 2", "give @s stone 64", "give @s stone 65",
    "give @s nothing", "give @s a:b", "give @s Stone", "give @s #planks", "give @s stone:", "give @s air", "give @s air 5", "give @a stone", "give @a stone 3", "give Guest diamond_sword 2", "give Nobody stone", "give @e stone", "give @e[type=player] stick 2",
    "give @s stone 6401", "give @s diamond_sword 101", "give @s ender_pearl 1601", "give @s ender_pearl 1600", "give @s torch", "give @s redstone 2", "give @s bread", "give @s oak_sign", "give @s cow_spawn_egg", "give @s water_bucket", "give @s wheat_seeds",
    "give @s nether_wart", "give @s wheat", "give @s string", "give @s nether_wart_block", "give @s totem_of_undying", "give @s enchanted_golden_apple", "give @s dragon_egg",
    "give @s stone[", "give @s stone[]", "give @s stone[] 2", "give @s stone{}", "give @s stone]", "give @s stone 2 ", "execute run give @s stone 0", "execute run give @s nothing", "execute as @a run give @s stick",
  ]))
})

test("command: what is taken away", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  await player.command("gamemode survival @a")
  await step()
  check("answers", Object.entries(await answers(context, [
    "clear @a", "clear", "clear Guest", "clear Nobody", "clear @e", "clear ", "give Guest stone 5", "clear @a",
  ])))
  const seen: string[] = []
  for (const command of ["give @s stone 5", "give Guest dirt 70", "clear @a", "give Guest stone 5", "clear @a", "give @s stone 5", "clear @a", "give @s stone 5", "clear", "give Guest stone 7", "clear Guest", "give @a stick", "execute as @a run clear"]) {
    seen.push(...Object.values(await answers(context, [command])))
  }
  check("one after the other", seen)
})

test("command: what hangs on the pointer is taken away too", async (context) => {
  const { player, step, check } = context
  const pickUp = () => player.act({ kind: "click", window: "inventory", slot: "hotbar.0", button: 0, input: "pickup" })
  await player.command("gamemode survival")
  await step()
  const seen: string[] = []
  for (const commands of [["give @s stone 5"], ["clear", "clear"], ["give @s stone 5"], ["give @s dirt 3", "clear", "clear"]]) {
    for (const command of commands) seen.push(...Object.values(await answers(context, [command])))
    if (commands.length === 1) await pickUp()
    await step()
  }
  check("answers", seen)
  check("what is left", player.inventory)
})

test("command: rules of the game", async (context) => {
  await context.player.command("gamerule mob_drops true")
  await context.step()
  const seen: string[] = []
  for (const command of [
    "gamerule", "gamerule ", "gamerule block_drops", "gamerule block_drops true", "gamerule block_drops true", "gamerule block_drops false", "gamerule block_drops false", "gamerule block_drops", "gamerule minecraft:block_drops", "gamerule minecraft:block_drops true",
    "gamerule block_drops maybe", "gamerule block_drops TRUE", "gamerule block_drops 1", "gamerule block_drops ", "gamerule block_drops true x", "gamerule block_drops true ", "gamerule block_drops \"true\"", "gamerule nowhere", "gamerule nowhere true", "gamerule a:block_drops", "gamerule Block_drops", "gamerule minecraft:nowhere",
    "gamerule respawn_radius", "gamerule respawn_radius 0", "gamerule respawn_radius 0", "gamerule respawn_radius", "gamerule respawn_radius -1", "gamerule respawn_radius x", "gamerule respawn_radius 1.5", "gamerule respawn_radius 99999999999", "gamerule mob_drops false", "gamerule mob_drops true", "gamerule natural_health_regeneration", "gamerule natural_health_regeneration false", "gamerule natural_health_regeneration", "gamerule natural_health_regeneration true",
  ]) seen.push(`${command}: ${Object.values(await answers(context, [command]))[0]}`)
  context.check("answers", seen)
})

test("command: difficulty", async (context) => {
  const seen: string[] = []
  for (const command of ["difficulty", "difficulty ", "difficulty easy", "difficulty hard", "difficulty hard", "difficulty", "difficulty normal", "difficulty peaceful", "difficulty peaceful", "difficulty x", "difficulty Easy", "difficulty 1", "difficulty easy x", "difficulty easy"]) {
    seen.push(`${command}: ${Object.values(await answers(context, [command]))[0]}`)
  }
  context.check("answers", seen)
})

test("command: random numbers start again", async (context) => {
  context.check("answers", await answers(context, [
    "random", "random ", "random reset", "random reset ", "random reset blocks/melon", "random reset minecraft:blocks/melon 5", "random reset blocks/melon 99999999999", "random reset blocks/melon -5", "random reset blocks/melon x", "random reset blocks/melon 1.5", "random reset a:b", "random reset A", "random reset a:b:c", "random reset *x", "random x", "random reset \"a:b\"",
  ]))
})

test("command: damage", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  await player.command("gamerule natural_health_regeneration false")
  await step()
  check("creative", await answers(context, ["damage @s 1", "damage @s 1 out_of_world", "damage @s 0"]))
  await player.command("gamemode survival @a")
  await step(70)
  const seen: Record<string, string> = {}
  for (const command of [
    "damage", "damage @s", "damage @s ", "damage @s 1", "damage @s 1.0", "damage @s 1.5", "damage @s 0.1", "damage @s .5", "damage @s 1.", "damage @s 0", "damage @s -0", "damage @s -1", "damage @s nan", "damage @s inf", "damage @s x", "damage @s 1e1", "damage @s 1x", "damage @s -", "damage @s 0.3333333333", "damage @s 1.23456789",
    "damage @a 1", "damage @p 1", "damage @a[limit=1] 1", "damage Nobody 1", "damage @s 1 minecraft:generic", "damage @s 1 fall", "damage @s 1 nothing", "damage @s 1 Generic", "damage @s 1 a:generic", "damage @s 1 fall x", "damage @s 1 fall ", "damage Guest 1 generic", "damage @s 1000000 x", "damage Guest 1 out_of_world",
  ]) {
    await step(25)
    Object.assign(seen, await answers(context, [command]))
  }
  check("answers", seen)
  check("health", player.saw("health").map(({ health }) => health))
  await step(25)
  const row: string[] = []
  for (const command of ["damage Guest 1", "damage Guest 1", "damage Guest 2", "damage Guest 100000", "damage Guest 1"]) row.push(...Object.values(await answers(context, [command])))
  check("in a row", row)
})

test("command: damage for a cow", async (context) => {
  const { player, step, check } = context
  await player.command("fill -8 69 -8 8 69 8 stone")
  await player.command("tp @s 0 70 0")
  await player.command("summon cow 3 70 -3")
  await step()
  const seen: string[] = []
  for (const amount of ["1", "1", "3 cramming", "0", "100", "1"]) seen.push(...Object.values(await answers(context, [`damage @e[type=cow,limit=1] ${amount}`])))
  check("answers", seen)
})

test("command: who is dead", async (context) => {
  const { player, server, step, check } = context
  await server.visit(["Guest"])
  await server.visit(["Third"])
  await player.command("kill Guest")
  await step()
  check("one", await answers(context, [
    "execute if entity @a", "execute if entity @e", "execute if entity @e[type=player]", "execute if entity @p[name=Guest]", "execute if entity @r[name=Guest]", "execute if entity @n[name=Guest]", "execute if entity @a[name=Guest]", "execute if entity Guest", "execute if entity @e[name=Guest]", "execute if entity @e[limit=1,sort=nearest,name=Guest]",
    "execute as Guest if entity @s", "execute as Guest run gamemode survival", "kill Guest", "kill @a",
  ]))
  check("all", await answers(context, ["execute if entity @e", "execute if entity @r", "execute if entity @p", "damage @p 1", "give @p stone", "tp @p 1 70 1", "kill", "kill @s", "execute as @a run kill @s", "kill @e"]))
})

test("command: items that lie around", async (context) => {
  const { player, step, check } = context
  await player.command("fill -8 69 -8 8 69 8 stone")
  await player.command("gamerule block_drops true")
  await player.command("tp @s 0 70 0")
  await player.command("setblock 4 70 0 oak_planks")
  await step()
  check("one", await answers(context, [
    "setblock 4 70 0 air destroy", "execute if entity @e[type=item]", "execute if entity @e", "execute if entity @e[type=!player]", "execute if entity @e[type=item,distance=..6]", "execute if entity @e[type=item,distance=..1]", "execute if entity @e[type=item,x=3,y=70,z=-1,dx=2,dy=1,dz=2]", "execute as @e[type=item] at @s if block ~ ~-1 ~ stone",
    "execute as @e[type=item] run gamemode creative", "execute if entity @a[type=item]", "gamemode creative @e[type=item]", "execute as @e[type=item] run kill", "execute if entity @e[type=!item]",
  ]))
  await player.command("fill 4 70 0 5 70 0 oak_planks")
  await player.command("fill 4 70 0 5 70 0 air destroy")
  await step()
  check("two", await answers(context, ["execute if entity @e[type=item]", "kill @e[type=item,limit=1]", "kill @e[type=item]", "execute if entity @e[type=item]"]))
})

test("command: modes", async (context) => {
  await context.server.visit(["Guest"])
  context.check("answers", await answers(context, [
    "gamemode survival", "gamemode adventure", "gamemode adventure @a", "execute if entity @a[gamemode=adventure]", "execute if entity @a[gamemode=!adventure]", "execute if entity @a[gamemode=survival]", "gamemode survival Guest", "execute if entity @a[gamemode=!survival,gamemode=!adventure]", "gamemode Survival", "gamemode 0", "gamemode creative @a",
  ]))
})

test("command: the day goes on while advance_time holds", async ({ player, step, check }) => {
  const ask = async () => { for (const what of ["time", "gametime"]) await player.command(`time query ${what}`) }
  await player.command("time set 23990")
  await step(1)
  await player.command("gamerule advance_time true")
  await ask()
  await step(1)
  await ask()
  await step(44)
  await ask()
  await player.command("gamerule advance_time false")
  await ask()
  await step(1)
  await ask()
  await step(30)
  await player.command("gamerule advance_time")
  await ask()
  await step(1)
  check("answers", player.messages())
})
