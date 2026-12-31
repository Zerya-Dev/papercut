# How to write a scene

A test places blocks, lets players act, and steps ticks. Vanilla says what is right, so a test holds no expected values.

```ts
import { test } from "mpt"

test("redstone lamp: turned on by a lever", async ({ scene, player, step }) => {
  await scene.place({ "0 0 0": "stone", "0 1 0": "lever[face=floor]", "1 0 0": "redstone_lamp" })
  await player.use("0 1 0")
  await step(5)
})
```

All functions and options are in [`src/run.ts`](../src/run.ts) (`Context`, `Player`, `Options`).

## The name

`subject: what happens (variant)`, in Minecraft's own terms and at most 63 characters. The viewer groups tests by the
subject and folds the variants of a loop by the bracket, so:

- Take the subject from this list, spelled like this: `block`, `button`, `chest`, `comparator`, `door`, `entity`,
  `fence gate`, `lever`, `note block`, `observer`, `piston`, `redstone block`, `redstone lamp`, `redstone torch`,
  `redstone wire`, `repeater`, `trapdoor`, `water`, and for what is not one block: `bench`, `chunk`, `connection`,
  `large room`, `machine`, `move`, `player`, `pose`, `push order`, `reset`, `schematic`, `tick order`, `update order`.
  A block without a subject of its own goes under `block`. Add a subject only when several tests will share it.
- A bracket at the end is only for what differs between variants of one test, which a loop usually makes:
  `piston: 2-tick pulse (sticky)`, `lever: powers the lamp behind its block (ceiling)`. Other names have none.
- Say what the scene does, not what vanilla answers: the result is in the `.expected` file.

## The scene

- Positions are `x y z` relative to a corner of the scene, and may be negative. The world around it is air: put `stone`
  under what needs support.
- `scene.place` causes no updates. A lamp beside a lit torch stays dark, and a wire without support stays, until something
  changes next to it. Place the scene as it would look after the game settled, or let the first action start it.
- For the same reason a bare `redstone_wire` is a dot that leads nowhere. Name its sides, such as
  `redstone_wire[east=side,west=side]`. A run has a note about every wire with an open side beside something that it
  connects to. If the test needs that, write `east=none`.
- Properties that you leave out have vanilla's default, which is `face=wall` for a lever and a button.
- A wrong name or property stops the test as `setup-failed`. `mpt live place` tells you before you write anything.
- For a rule that holds for many blocks, `everyBlock()` gives all of them with their properties, so that no list has to
  be kept. [`tests/every-block`](../tests/every-block) sorts them into families.

## A machine from the game

`await scene.load("machines/door.schem", { at: "0 0 0" })` adds the blocks of a file, by its path from the test file. Its
lowest corner comes to `at`. After that it is like `scene.place`, and both can be used in one scene.

- It reads `.schem` (Sponge, versions 2 and 3), `.litematic`, and the `.nbt` of a structure block. An old `.schematic`
  with numbers has to be converted first, and the message says how.
- `mpt schematic door.schem` shows what is in it and where its levers, buttons and plates are. With `--test my-door` it
  writes a first test. `mpt explore door.schem -e vanilla -e papercut` tries every control on both servers.
- Only blocks are loaded. Entities, the contents of containers and scheduled ticks are left out, and a note says so in
  every run. A comparator that read a full chest finds an empty one.
- Blocks stay as they were saved, also those from an older Minecraft. A name that Minecraft does not know any more stops
  the test.
- A scene goes from `-49 -128 -49` to `62 255 62`, because the player sees no further, and has at most 100000 blocks,
  everything that is loaded and placed together. On servers without a driver it goes from `-33 -14 -33` to `30 17 30`.
- A machine that is longer or flies away: see [A machine that flies](#a-machine-that-flies).
- Only commit a machine that you built yourself or that its author lets you share. `just guard`
  refuses every `.nbt`: save such a machine as `.schem` or `.litematic`.

## A machine that flies

- `test("machine: flyer crosses 200 blocks", { room: "large" }, async ...)` gives the scene room from `-161 -128 -161` to `174 255 174`. Only
  such a test gets a server that sends and ticks that much, so ask for it only when the usual room is too small, and
  keep these tests together in a file: every change between the two rooms starts another server. Servers without a driver
  report `unsupported`.
- To fly further, move the player along with `player.moveTo`, at most 9 blocks in one step. What the player sees goes
  with them.
- Everything must stay in sight. A block that changes at the edge of what the player sees, or a block that is left behind,
  ends the test with an error: what happens there next would be missing from the result. So break the
  ramp and stop the clocks at the start before the player leaves.

## The player

- `Tester` flies in creative mode at `-0.5 2 -0.5`, beside the corner of the scene, and looks south. Eyes are at
  `y = 3.62`.
- The reach is about 4 blocks in each direction from the corner. A click that is too far away does nothing and says
  nothing. Go closer with `player.moveTo("4 2 -1")`.
- `use(pos)` clicks the middle of the **top** face. Another side is `{ face: "north" }`: the held block is placed on that
  side, so `use("0 0 0", { face: "east" })` places at `1 0 0`. `{ at: "0.5 1 0.1" }` is an exact point in the block, for
  doors, slabs and trapdoors.
- `hold(item)` takes item names: `redstone`, not `redstone_wire`.
- `useAhead(0.1)` uses the item in hand in the air; `release()` lets go of it, as a bow needs.
- Blocks that look at the player, such as pistons and observers, use yaw and pitch: `moveTo(place, { yaw, pitch })`.

## Ticks

- Tick 1 belongs to the scene. An action waits for the next `step`, so **the first result comes in tick 2**.
- Without `step` after an action, nothing happened. Step far enough to see the end, for example the lamp going out.
- A test compares every block change in every tick, as the player sees it. `check(name, value)` compares only the named
  values instead, which is right when the rest is not the point.
- A large machine changes ten thousand blocks and more. `check("after 20 ticks", player.digest())` keeps a hash of every
  change up to now in the place of the changes. Do it every few ticks: the first check that differs says where to look,
  and `mpt explore` on both servers shows the block.
- An object of at least 8 texts, such as what became of each block, is a table: a failure names the row, and the
  `.expected` file has one line for each text. With checks, a scene of more than 100 blocks is recorded as a hash.
- A test must be able to fail. A scene in which nothing changes is refused when it is recorded.
- Items that drop from blocks are off (`block_drops`), and so are random ticks (`random_tick_speed`), mobs, weather and
  the daylight cycle.

## Mobs, items, windows and other players

```ts
test("chest: keeps its items across a server restart", async ({ scene, player, server, step, check }) => {
  await scene.place({ "0 0 0": "chest" })
  await player.give("diamond", 3)
  await step(1)
  const chest = await player.open("0 0 0")
  await chest.put("diamond", 2)
  await chest.close()
  await step(1)
  await server.restart()
  await player.join()
  check("after", await player.open("0 0 0"))
})
```

- These things count only when a test checks them: `player.entities()`, `player.entity(name)`, `player.inventory`,
  `player.health`, `player.window()`, and `player.saw(kind)` for everything of one kind (`sound`, `effect`, `particles`,
  `entity`, ...). A server or a test player that cannot give them makes the test `unsupported`, never a pass.
- Entities and windows have names instead of numbers: `zombie`, `zombie#2`, `window`, or the name of a player.
- `scene.spawn(type, pos, data)` takes the data of `/summon`. Without data a zombie is an adult that carries nothing.
  `{NoAI:1b}` keeps a mob in its place, `scene.floor("stone", { size: 9 })` gives it something to stand on.
- An item that is thrown flies in a random direction. Spawn it instead:
  `scene.spawn("item", "3 1 0", '{Item:{id:"diamond",count:3},PickupDelay:0}')`.
- Mobs ignore a creative player: `player.command("gamemode survival")`. A survival player in the air is kicked, so put a
  floor there first.
- `server.addPack("mine", { "data/a/tags/block/b.json": { values: ["stone"] } })` writes a data pack into the world, and the
  command `/reload` or `server.restart()` makes the server read it. A test with packs costs a server of its own, so put
  many cases into one.
- In survival mode a block takes time: `player.break("2 1 0", "start")`, some steps, then `player.break("2 1 0", "stop")`.
  Others see the cracks: `player.saw("cracks")`. Drops need `player.command("gamerule block_drops true")`, and what a block
  gives is the same every time after `player.command("random reset minecraft:blocks/gravel 5")`.
- A player falls only by saying so: moves of at most 10 blocks downwards, the last one with `{ ground: true }`. Hurt
  players heal, unless the rule `natural_health_regeneration` is off. `player.respawn()` brings back a dead one.
- `player.pick("2 1 0")` is the click with the middle button. Which slot it chose is in `player.inventory`.
- `server.stop()` and `server.start()` are the two halves of a restart. In between, `new SavedWorld(server.world)` from
  `mpt/saved` reads and changes the files of the world. `server.stop({ kill: true })` gives no chance to save, and
  `server.refuses()` tells whether a server ends instead of starting on this world.
- `-e vanilla+papercut` lets Papercut go on after the first restart of a test. The expected result is the one of vanilla
  alone, so write the test for one server, and give each server of a chain of three its own restart.
- `chest.press(button)` presses a button of the window: 1 and 2 turn the pages of a lectern. `values()` are the numbers that
  the window shows, such as this page. `chest.choose(slot, index)` picks an item in a bundle.
- `anvil.rename("A")` types a name.
- `table.recipe("stick", { all: true })` clicks a recipe in the recipe book. The player must know it: `/recipe give`.
- `player.write("2 1 0", ["one", "two"])` closes the editor of a sign that the player placed or clicked before.
- `leave()` takes no time and `join()` one tick. After `server.restart()` nobody is in the world until they join.
- A command that the server does not know makes the test `unsupported`, unless it has `{ mayBeUnknown: true }`. So does the
  answer "NAME has no ... yet" of a server with this name, which knows the command but lacks something for it.
- A move over 10 blocks is refused by vanilla. The test then stops and says so. Use `player.command("tp ...")`.
  In a test about refused moves `player.tryMoveTo(place)` goes on from wherever the player is then.
- A mob that thinks does something else in every run. `{ seed: "1" }` as the last argument of `scene.spawn` makes it the
  same each time, and `server.entities("cow")` gives exact numbers after each tick: place, goals, path and the state of its
  random numbers. The first tick with another state shows where a server decided differently. Both need a driver.
- Without a seed, `movement_speed` 0 keeps a mob from walking, while it still falls and flies back. Wheat in the hand of a
  player decides where a cow goes. [`tests/cow.test.ts`](../tests/cow.test.ts) uses all of this.
- **Random results** need `{ repeat: 20 }`. Each repetition checks numbers, and all values together are compared with the
  recorded ones by distribution. A server with the right behaviour fails such a check once in a million, and a small
  difference can stay hidden. [`protocol.md`](protocol.md) has the statistics.

## The Nether and the End

A test that leaves the overworld is `test(name, { dimensions: true }, body)`. `scene.place(blocks, { in: "the_nether" })`,
`scene.spawn(type, pos, data, { in })`, `server.block(pos, { in })` and `server.entities(type, { in })` work there, and
`player.dimension()` and `player.saw("dimension")` tell where the player is. An entity can only be spawned where chunks
are loaded, so without a player there it takes `execute in the_nether run forceload add 0 0`.

A player's answer to a crossing reaches the server with what they do next, and until then nothing hurts them. Give them
one harmless command and a step before a scene does.

## Natural spawning

Mobs do not spawn by themselves until `player.command("gamerule spawn_mobs true")`, and what comes then is chance.
`server.spawnInChunk([1, 0], "monster", { seed: "1", times: 500 })` runs only the part of one chunk and one category,
which the same seed makes the same each time, see [`protocol.md`](protocol.md#spawning-in-one-chunk). Spawning picks a
height between the bottom of the world and the ground, so a floor near `y = -127` needs far fewer `times`.

## The connection itself

```ts
test("noise harms only its sender", async ({ server, player, step, check }) => {
  const [guest] = await server.visit(["Guest"])
  // No packet has the id 16383.
  await guest!.send([Uint8Array.of(0xff, 0x7f)])
  await step(1)
  check("still here", (await server.status()).pong)
})
```

- `server.visit(names)` lets people in, all at the same moment, and sends them away after the test. `welcome()`,
  `received()` and `blocks()` say what they were sent. How many ticks a visit takes is different every time, so such a
  test compares only its checks, and what it builds should be at rest before.
- `player.messageKeys()` gives the messages with keys, arguments and colors, `player.messages()` in the words of the game. Only
  record the first ones: the words are Mojang's.
- `player.received()` works for the players of the test as well. Its `faults` should be empty.
- `player.saw("acknowledged")` has, for each click, the blocks that the player knew when the server confirmed it.
- `server.call(callers)` opens a connection for each entry, sends its bytes and hangs up. `server.end()` returns the exit
  code of the server, and has to be the last thing in a test.
- `test(name, { compression: 256 }, ...)` asks for a server that compresses packets.

## From an idea to a result

| Step | Command |
| --- | --- |
| Try it on both servers | `mpt live start -e vanilla -e papercut`, then `mpt live place`, `use`, `step`, `look` |
| Make a test of it | `mpt live save my-scene` |
| Try a machine from the game | `mpt explore door.schem -e vanilla -e papercut`, or `mpt live load door.schem` |
| Look at it | `mpt schematic door.schem`, or `mpt view door.schem` in a browser |
| Make a test of it | `mpt schematic door.schem --test my-door` |
| Play it in the real game instead | `mpt codegen my-scene --view`, then join, build, `!start`, use it, `!done` |
| Run a file you wrote by hand | `mpt explore mpt/tests/my-scene.test.ts -e vanilla -e papercut` |
| Understand why a test fails | `mpt why "a part of its name"`, see below |
| See a run tick by tick | `mpt show <run file>`, or `mpt view` in a browser |
| Get a quick draft | `mpt record my-scene --draft`: one run on one warm server |
| Record the result | `mpt record my-scene`, or `mpt record --confirm` for all drafts: five fresh servers |
| Compare Papercut | `just mpt-test my-scene` |
| Compare it again after every save | `just mpt-watch my-scene`, with `--view` also in a browser |
| Let the machine look for differences | `mpt fuzz`, see `mpt fuzz --help` |
| Compare the chunks of a new world | `mpt worldgen`, see `mpt worldgen --help` and below |

`mpt` is `just mpt`. A matching draft is `unconfirmed`, never a pass, and git ignores drafts. `-t` is a part of the test
name as **plain text**, not a pattern: `-t "pulse (sticky)"` needs no escaping.

`mpt why` answers for one failing test in about 40 lines: the first difference with the step before it, what changed around
it on both sides, what the server did to that block, and which other tests fail in the same way. It reads the last run and
runs the test first if something has changed since, so it can be the first command after a red suite. The first difference
is the first by tick and then by position, so when several blocks differ in that tick, look at all of them. For a test with
`check` it knows only the wrong value, and names the command that compares the blocks with vanilla. `--json` gives data.

To judge a whole part of Papercut, play a fixed list of small scenes and count the ones that differ. With `--known`,
vanilla plays them only the first time:

```sh
just mpt fuzz --seed 1 --count 2500 --size 3,3,3 --actions 4 --all --known .mpt/known-pistons.jsonl \
  --blocks piston,sticky_piston,redstone_wire,redstone_block,slime_block,obsidian,stone,glass,lever,observer,repeater
```

## World generation

`mpt worldgen` needs no scene, no players and no server. It asks a generator for chunks and compares one layer after the
other, from the noise biomes to the features, so that the first wrong layer is named and not only the wrong block.

```sh
just mpt worldgen                                      # papercut and the recorded chunks of all worlds
just mpt worldgen nether --layer density               # one world and one layer
just mpt worldgen live --time 600                      # random worlds against vanilla, without recorded results
just mpt worldgen live --seed 7 --chunk -3,12          # one chunk
just mpt worldgen show --seed 7 --chunk -3,12          # one chunk for the viewer, also without a difference
just mpt worldgen bench                                # how fast both are
```

The worlds are in `mpt/src/worldgen/worlds.ts`, their results in `mpt/worldgen/`. For a new one add a line there and run
`mpt worldgen record <name>`: it chooses chunks with as many different biomes, blocks and heights as possible.

Structures are off, except in the recorded worlds `structures-...` and where `--structures` names their sets. The chunks
are then drawn where such a structure starts or where one of its pieces lies. The layers come in the order in which
mistakes spread: which chunk is a start, its pieces, the chunks that they touch, the ground around them, and with the
layer `features` the blocks:

```sh
just mpt worldgen live --structures villages,igloos --time 300 --bugs 20
just mpt worldgen live --structures all                # every set that papercut says it can make
```

The first 20 chunks of a run that differ are saved in `.mpt/terrain`, each with the command that opens it: `mpt view <file>`.
The page shows both sides in 3D, layer by layer, with every place that differs and the first wrong feature. "Hollow" leaves
out the rock at the edges, so that caves can be seen from outside. The files hold what vanilla generates: do not commit them.

Two layers come last. `block-entities` has the data of chests, spawners, vaults, bee nests, signs and other such blocks, and
`updates` has the scheduled ticks and the blocks that look at their neighbours once the chunk is ready, such as water that
starts to flow. As long as a server does not have them, the comparison says so and exits with 1: choose the layers with
`--layer`.

The layers `mobs` and `structure-mobs` have a line for each mob that a new chunk gets, and for each entity that its
features add. They are not recorded, and only `live` compares them. About one chunk in ten tries to make mobs, so with
`--layer mobs` alone only such chunks are drawn:

```sh
just mpt worldgen live --layer mobs --time 300 --bugs 20
just mpt worldgen live --layer structure-mobs --structures villages
```

The layer `features` has the trees, ores and everything else that is placed on the terrain. It takes much longer than
the others, so it has worlds of its own, `features-...`, and is best compared alone:

```sh
just mpt worldgen live --layer features --time 600 --bugs 100
```

It names the first feature that is wrong, and counts at the end how often each one was the first. One that comes later in
the same chunk shows only when the first one is right.

## In a sandbox

- The first run needs `registry.npmjs.org` for pnpm and `maven.fabricmc.net` for the vanilla driver, later ones need no
  network.
- pnpm wants its store in a place it may write: `export pnpm_config_store_dir=$TMPDIR/pnpm-store`.
- If programs end together with the command that started them, run `mpt live start --foreground` as a background task.
- Two vanilla servers at once are enough for one machine. `mpt fuzz` starts two unless you say `--pairs 1`.
