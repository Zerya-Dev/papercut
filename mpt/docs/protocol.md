# MPT protocol

The shapes are in [`src/protocol.ts`](../src/protocol.ts). This file holds the rules they cannot express.
`mpt driver -e <engine>` checks a server against most of them.
The reasons are in [ADR 0004](../../docs/decisions/0004-mpt.md).

```
test.ts ── mpt ──┬── driver, inside the tested server      (JSON lines over TCP)
                 └── test player, Mojang's packet classes  (JSON lines over stdio) ── Minecraft protocol ── server
```

## Starting a server

- The runner starts the server with `MPT_READY=<file>`. This variable turns the driver on; without it there is no driver.
- The server binds the game port and the driver port to `127.0.0.1` with port 0, and writes the real ports to that file
  under a temporary name, then renames it. So parallel runs never fight for a port.
- That file may also hold `"tests": "<path>"`. Then the runner appends one JSON line `{ "at", "test" }` to that path before
  each `reset`, with the time in milliseconds and the name of the test. It is for servers that record what passes, such
  as the packet proxy, and changes nothing else.
- That file may also hold `"datapacks": "<path>"`, the folder with the data packs of the world. The runner then writes packs
  into it during a test, and the test lets the server read them with `/reload` or a restart. A `/reload` has ended when
  the tick with the command ends. Afterwards the server is not used for another test.
- `MPT_WORLD=<path>` is the folder for the world, which does not exist yet. The capability `saves-world` says that the server
  keeps its world there in vanilla's format, see "The same world on another server".
- With `MPT_VIEW=<chunks>` the test needs more room than usual. The server then has at least this view distance and ticks
  everything that a player sees with it. A server that ignores it is noticed when the player joins.
- With `MPT_COMPRESSION=<bytes>` it compresses packets from this size on. Without it, it compresses nothing. A server that
  cannot compress ignores it, and the test runs with a note about that.
- The server exits when its driver connection closes, so a killed runner leaves nothing behind.
- Players join in offline mode, in creative, flying, at `0.5 66 0.5`.
- The test player process exits when its stdin closes. Its stdout carries only protocol lines, logs go to stderr.

## Joining

- Logging in needs ticks, and the server only ticks inside `step`. So the runner steps one tick at a time until `join`
  answers. How many ticks that takes means nothing, and the runner always sends `reset` afterwards.
- `join` answers once the player is in the world and has received the chunks around the joining position.
- `view` in `join` is the view distance that the player asks the server for, the same as `MPT_VIEW`. Then `join` answers
  only when all of these chunks are there, and with the error `unsupported` if the server's own view distance is smaller.
  Without it the player asks for 2, like Mojang's client before it knows its settings.
- `name` in `join` is what the player tells the server, when the runner calls it something else. The id in its hello is
  a wrong one, because in offline mode the server has to work it out from the name.
- `player:welcome` answers with what the server said before the first tick in the world. Registries and tags are hashes.
- `sent`, in the answers to `join`, `act` and `observe`, counts the play packets the player has sent since this `join`,
  including those it sends on its own, such as the answer to a teleport.
- Every action is one client tick: the player ends it with the packet a real client sends at the end of its tick.
- `use` clicks the middle of the face, or the point `at`: the distance from the lower north-west corner of the block, from
  0 to 1 on each axis. It matters for doors, slabs, trapdoors and other blocks that look at where they were clicked.
- `break` with a `phase` is one of the three things that a client says while it breaks a block in survival mode: `start`,
  `stop` when it thinks that the block is through, or `give-up`. The runner decides how many ticks lie between them.
- `move` with `ground` says that the player stands on something. A server believes it when it works out the damage of a
  fall. Without it the player says that it is in the air.
- `pick` asks for the item of a block, like a click with the middle button, without the contents of the block.
- `drive` is what a client says about the vehicle that it steers itself, such as a saddled pig under a player with a carrot
  on a stick: where the vehicle is now (`to`, its feet), where it looks and whether it stands. The player has no physics,
  so the test says the way. A player turns in the saddle with `move` and `yaw`; its place in that `move` counts for nothing.
- `paddle` says which paddles of the steered boat move (`left`, `right`). `keys` says which movement keys are `held` from
  now on: `forward`, `backward`, `left`, `right`, `jump`.
- `write` sends the four `lines` of a sign, for its front or, with `back: true`, its back.
- `press` presses a button of a window by its number, `choose` picks one item of the bundle in `slot`, `shut` closes a slot
  of a crafter.
- `rename` types a name into the anvil that is open.
- `recipe` lays out a recipe from the recipe book. The numbers of recipes are the server's own, so it is named by what it
  makes; if the player knows several, the first one counts.
- `use-ahead` looks for the block with Mojang's shapes, in the blocks this player knows. Buckets are used without a block,
  because they look for fluids themselves. Entities do not stop the look, `interact` clicks on one by its name.
- Clicks carry a number, and the server acknowledges them after it has sent the changes of blocks. Until then a client
  shows its own guess. The probe `acknowledged` holds what the player had been told about the block at that moment.
- `player:received` lists what breaks these rules although it can be read: a chunk that comes twice or was never there, a
  wrong count of blocks, light for other sections than announced, an entity that appears twice. `reset` empties the list.
- A player keeps what it sees until a tick marker and an `observe` take it. From more than 200 000 blocks and probes on,
  which a generated world reaches in a change of dimension, `observe` is an error until tick 0.
- `player:column` returns every block of the chunk `chunk: [x, z]` that this player has, y fastest, then z, then x: `states`,
  and in `runs` a number of a state and how often it follows, in turns. `light` has such runs of the
  light that the server told, that of blocks plus 16 times that of the sky. All are empty for a chunk that is not there.
- `player:send` sends bytes as packets, broken ones too. They count in `sent`.
- Test players are operators, so the action `command` can do anything.
- Requests for different players may be in flight together. Answers carry the `id` and come in any order.
- A server that does not know what an item does lists it in its capabilities, for example `no-item:water_bucket`. A test
  that holds it or is given it is then `unsupported`, instead of a click that silently does nothing.
- Several `act` of one player may be in flight too, all those of one tick. They are done and answered in the order in which
  they came. The runner waits for them before the next request of another kind.

## People

`mpt codegen` lets a person play on a server with a driver. Their game connects to the gateway (`mpt/java/run proxy
gateway`), which passes everything on to the game port.

- The runner steps one tick every 50 ms, also while nobody is there: logging in needs ticks.
- The gateway counts the play packets of the person like the test player counts its own, so that `step.received` holds
  for them too. What they did is therefore handled in exactly one known tick, and what they saw ends with the marker.
- A chat message that starts with `!` is not passed on and not counted. The runner obeys it after the server has handled
  everything the person did before it.
- Each click, broken block and command gets a tick of its own, so on a slow server they are handled one after the other.
  That is why every event of the gateway says in `sent` how many packets came before it.
- When a person leaves, the gateway stays connected to the server until the runner calls `release`, because the server may
  not have handled everything yet.

## The world

- After `reset` the world is empty: air everywhere, biome `plains`, dimension `overworld`, noon, clear weather, no mob
  spawning. Tick, game time, random sequences and scheduled ticks start again. Players stay connected and go back to the
  joining position.
- `reset` ends with marker 0 to every connected player. Whatever the player sent before it saw that marker is dropped.
  After every `reset`, and before the next `act`, the runner calls `observe` with tick 0 for each of them. Otherwise an
  old marker with the same number could answer the next `observe`, and a click could be dropped with the old world.
- `reset` brings back what players see as well. A server may change a block without telling anyone, as vanilla does when
  a piston pulls its head in, and then a player still sees the old block there. So the server sends the block again at
  every position where it changed without the players learning it.
- `seed` is a signed 64-bit integer in decimal. A test with `repeat` gives each repetition another one.
- It stays noon and clear: the rules `advance_time`, `advance_weather` and `spawn_mobs` are off, and so is
  `show_advancement_messages`. So is `block_drops`, because dropped items fly in a random direction, may press a plate or
  a tripwire, and would make the same scene end differently. `random_tick_speed` is 0, or leaves would decay and crops
  grow by chance. A test that needs drops or random ticks turns the rule on with a command.
  Everything else has vanilla's default value, and so has the world's spawn point, also after `/setworldspawn`.
- `scene` places blocks without causing updates, all at once and between two ticks. A property left out has its default
  value. An unknown block or property is the error `invalid`, and nothing is placed.
- Blocks removed by `reset` reach players before marker 0, and blocks placed by `scene` before the marker of the next
  tick. Each arrives as a block change event, not inside a new chunk: otherwise the runner cannot check it.

## Time

- With a driver the server runs only inside `step`. Between steps the whole main loop waits: no block, entity, player or
  connection logic runs. Network threads may keep receiving, and keep-alives do not disconnect anyone.
- `step.received` maps every connected player to the latest `sent` the runner knows. The server waits for that many play
  packets and handles exactly those before the first tick of the step; later ones wait for a later step. This makes
  "click, then 5 ticks" exact, and no automatic answer lands in a random tick. After 10 seconds of waiting the answer is
  the error `timeout`, and no tick runs. A player that is missing from the map has nothing new to handle.
- Packets of several players are handled in the order in which the players joined. As in vanilla, commands run before
  the other packets of the same step, so a command overtakes an earlier click.
- Ticks inside a step run as fast as possible. Their number, not the clock, decides the result.
- **Marker:** after everything that tick N sends to a player, the server sends them the custom payload `mpt:tick` with N
  as a big-endian signed 64-bit integer. What a player received between markers N-1 and N belongs to tick N.
- `step` answers after the last tick has ended and its packets were handed to the connection. The runner then calls
  `observe` with that tick, which waits for the marker.
- The order of block events inside one tick means nothing and must not be compared: vanilla sends changed chunks in a
  random order.
- `outOfSight` in the answer to `observe` is the first position of this step where the player may miss what comes next: a
  block changed right beside a chunk that the player does not have, or a chunk that was not empty went away. The runner
  ends the test there, except in tick 1, when the scene arrives. The result would lack something without
  saying so.
- When the player has lost the connection, `observe` answers at once, and its last event is `disconnect`.

## Other dimensions

With the capability `dimensions` a driver has `the_nether` and `the_end`, empty like the overworld after `reset`.

- `scene`, `spawn` and `entities` take a `dimension`, such as `the_nether`. Positions are that dimension's own.
- `block` takes `{ pos, dimension }` and answers `{ state }`.
- `reset` with `dimensions: true` asks to keep the chunks that nobody is near. Such a server serves no other test.
- No dimension has a dragon fight.

A player who goes to another dimension sees every block of the old one as air, and the blocks of the new one arrive as
block changes. The player also gets a `dimension` probe with the names of the packets of that tick, without those of
the chunks: how many of those one tick holds depends on the machine.

## Spawning in one chunk

With the capability `spawn-in-chunk` a driver knows the request `spawn_in_chunk`, between two ticks. It runs the part of
natural spawning that is about one chunk and one category of mobs, so that the same ground and players give the same mobs.

- `chunk: [x, z]` counts in chunks from the chunk of the origin of the tests, which is the chunk [0, 0] of the world.
- `category` is `monster`, `creature`, `ambient`, `axolotls`, `underground_water_creature`, `water_creature` or
  `water_ambient`.
- The world's random source gets `seed`, a signed 64-bit integer in decimal, once. Then spawning runs `times` times, one
  after another, with the source going on. Nothing else draws from it in between.
- Not asked: the mob caps, the spawn costs of a biome, the game rules, whether the category's turn has come, and whether
  entities tick in the chunk. Everything else is, also the distance to players and to the world's spawn point.
- With `keep: false` the mobs of one time are taken away before the next. With `true` they stay and are in each other's way.
- It answers `{ mobs, random }`. `mobs` are in the order in which they are added, with those that another one brings:
  `time` (from 0), `kind` without `minecraft:`, `pos` as a text such as `"4.5 1 9.5"` from the origin of the tests, `yaw`
  (the 32-bit float widened to a double) and `is_baby`, what it was born with: `can_pick_up_loot` and `equipment` and `drop_chances` as vanilla's text of NBT (fields sorted by name, no spaces, numbers
  with the letter of their type), left out when the saved mob has no such field. `vehicle`, only of one that rides, is the place in
  `mobs` of the one it sits on, or -1 for one that was in the world before. `random` is the state of the world's source at the end, as
  `entities` tells it for mobs.
- A server that lacks a kind lists it all the same and draws its birth, but the mob does not come into the world.
- No tick passes, and nothing changes but the mobs.

## The world's source

With the capability `world-random` a driver knows the request `world_random`, between two ticks. It answers
`{ random }`, the state of 48 bits of the world's source in decimal, as in "Inside entities". With `seed`, a signed 64-bit
integer in decimal, the source gets that seed first, as `setSeed` of Java's `Random` does.

While mobs do not spawn and `random_tick_speed` is 0, nothing but the doings of blocks and entities may draw from the
world's source in a tick, so that a test can say what it gives later. Vanilla draws the order of its chunks from it, and
its driver leaves that out then.

## Rights

A driver makes every player an operator of level 4. With the capability `rights` it knows the request
`set_rights { player, level }`, between two ticks: 0 takes the rights away, 1 to 4 make the player an operator of that
level. A player who is online is told, as after `/op` and `/deop`. `reset` gives everyone level 4 again, and a restart
does too.

## Probes

Everything here is optional. A player or driver that cannot do it says so, and a test that needs it is `unsupported`.

- `observe` may answer `probes` besides `events`. Leaving it out means "this player cannot see such things", and an empty
  list means "nothing happened". The runner never takes the first for the second.
- A server that never sends some kind of thing lists it in its capabilities, for example `no-probe:sound`. Tests that look
  at it are then `unsupported`.
- **Names instead of numbers.** The first zombie a player sees after `reset` is `zombie`, the next `zombie#2`, also when the
  first is gone. Players are called by their name. Windows are `window`, `window#2`. Each player counts for itself.
- Positions have four decimals, because vanilla sends movement in steps of 1/4096. In a run file they are relative to
  `origin`, like all others.
- `inventory` and `window` report a slot when it changed for this player, not every time the server sends it. The player
  does not guess the result of its own clicks: it asks the server for it and believes the answer.
- Slots of the player have the names of vanilla's command `item`: `hotbar.0`, `inventory.0`, `armor.feet`,
  `weapon.offhand`, `player.cursor`. Slots of a window count from 0 and leave out the player's own.
- `recipe` tells what comes into the recipe book and goes out of it, by what it makes. `announced` is whether the client
  shows a message. A `ghost` is a recipe that the player clicked and could not lay out.
- Items are written as in the command `give`: `diamond_sword[damage=5]`, without the prefix `minecraft:`.
- `advancements` is every `update_advancements` as it came, and `advancement-tab` the server's choice of a tab of that
  screen, which the action `advancement-tab` asks for. Times of criteria are left out, they differ from run to run.
- `waypoint` is every `waypoint` packet. Several of one tick may come in any order: vanilla goes through a set.
- The player has no physics. It is not pushed and does not fall.
- An entity that moves is told every few ticks. `steps` in such a `move` are the places in between, when the server sent
  them. `ground` is only there when it changed, and `velocity` is what the server said last, not what one could work out.
- `experience` tells the bar, the level and the points in all when one of them changed.
- `state` tells health, age, variant, `air`, `frost`, the points of an experience orb and what else decides the look, such as
  the size of a slime, when they change. What nobody told has its usual value.
  `aggressive` is the raised arms of a mob. It is only told once it was true.
- `passengers` of an entity are the names of those who sit on it, the first first, told when they are others than before.
  The player itself has its name there.
- `put-back` of a vehicle: the server did not take a `drive` and says where the vehicle is. The test goes on.
- `fly` is what a client sends when its player starts or ends a flight.
- `push` is `add_entity_motion`: what the client is to add to the velocity of the entity, also of the player itself.
- The effect `explosion` is the `explode` packet: `pos` is its centre, `power` and `cells` its float and its number of
  taken cells, `particle` and `sound` are there if the packet has them, and `blockParticles` are lines of
  `<particle> <scaling> <speed> <weight>`.
- `fuse` in `state` is the ticks until primed TNT explodes, when the client is told.
- `swelling`, `charged` and `lit` in `state` are of a creeper: the way it swells (1 or -1), and whether it is charged or
  has been lit. They are told when they are others than before, at first when they are not -1 and false.
- `left_paddle` and `right_paddle` in `state` say whether a boat rows with them.
- `boost` in `state` is the ticks that the boost of a ridden pig takes, 0 when it is over.
- `refused` means that the server put the player back after a `move`. The runner ends the test there, because the rest of
  it would happen in the wrong place. It goes on when the last `move` of this player has `mayBeRefused`.

## Changing the world during a test

- `spawn` adds an entity between two ticks, with nothing random: like `summon` with data, so a zombie is an adult without
  equipment. `data` is written as in that command.
- A client may learn of what `spawn` added only with the next `step`.
- With the capability `seeded-mobs`, `spawn` takes `seed`, a signed 64-bit integer in decimal. It is set as the last thing
  of the birth, on the entity's own random numbers, like `setSeed` of Java's `Random`. Every entity that the `spawn` adds,
  passengers too, gets this same seed. What it does afterwards is then the
  same on every server that draws the same numbers in the same order. The random numbers of the world stay as they are.
- A mob or projectile that is born during a `step`, such as a baby or an arrow of a dispenser, gets a seed too, once a `spawn` had one since the last `reset`: 1 for
  the first one born since then, 2 for the next one, and so on. It is set before the first draw of the birth, so the draw
  of the UUID comes from it.
- `give` puts items into a slot of the player, without a sound or a message, as the command `item replace` does.
- `connect` handles logins and sends a new player the world without a tick of the game. The runner repeats it until `join`
  answers, and then steps one tick, because the server ignores a newcomer's hands until it has confirmed its position.
- `leave` answers when the server has closed the connection. The player is gone in the next tick.
- `stop` answers, then saves everything and ends the process with code 0. The runner starts the same command again in the
  same folder with `MPT_RESTARTED=1` and a new `MPT_READY`. The server then keeps the world it finds, with its rules and
  time. Its ticks count from 0 again, and the runner adds them to the old ones. Nobody is in the world after a restart,
  and the server is not used for another test.

## The same world on another server

`mpt test -e vanilla+papercut` starts vanilla, and after the first restart of a test Papercut goes on with its world. The
last server of such a chain stays. This needs `saves-world` on both sides, otherwise the test is `unsupported`:

- After `stop` everything is in `MPT_WORLD`, also what `reset` has set: the seed, the rules, time, difficulty and mode.
- With `MPT_RESTARTED=1` the server takes over what it finds there, whoever wrote it.
- Nothing is saved by the clock until a test asks for it with the command `/save-on`, so that no test depends on real time.
- A server that refuses a world ends before it writes `MPT_READY`, and leaves all files as they are. It should end with a
  code other than 0 and the reason in the last line of its error output.
- A test may kill the server and start it again. Then only what was saved before counts.

## Inside entities

With the capability `entities` a driver knows the request `entities`, without parameters, between two ticks. It changes
nothing and answers `{ entities: [...] }`, everything but players by rising id. This finds out in which tick a mob takes
another way, and why.

- The fields are in `InnerEntity` in [`src/protocol.ts`](../src/protocol.ts). A field that a server cannot tell is left out.
  `path` is `null` when there is none.
- Doubles have all their digits. Floats are widened to a double first: 0.2 is `0.20000000298023224`.
- `random` is the state of 48 bits after the last draw, not the seed that would lead to it.
- The names of `goals` are those of vanilla in small letters, with `stroll` for every walk without an aim and
  `look_around` for looking at nothing. Others: `float`, `panic`, `breed`, `tempt` (twice for a pig), `follow_parent`,
  `eat`, `look_at_player`, `attack`, `break_door`, `through_village`, `trample_turtle_egg`, `spear`, `swell`, `avoid`.
- `swell` as a number is how far a creeper has swelled, its ticks towards the explosion. A client is never told it.
- `targets` are the running goals of the second list, with which a mob looks for someone to fight: `hurt_by_target`, and
  for the nearest of a kind `player`, `villager`, `iron_golem`, `turtle`. `target` is the `id` of whom it fights, or 0.
  `aggressive` is what a client learns as raised arms.

## Messages

A message has `text`, what somebody with the English client reads, and `keys`, the same without the words of the game:

```
red command.unknown.command
gray 'setblock ' + red underlined 'x' + red italic command.context.here
commands.setblock.success(1, 2, 3)
```

- A key of the language file stands as it is, with its arguments in the types that the server sent: `1` is a number and `'1'`
  a text. Literal text is in `'`, and `\` stands in front of `'` and `\`.
- Parts are joined by ` + `. Empty ones are left out, and text of one look is one part. Each names its color and style, an argument only what differs from its
  message.
- What happens at a click or under the pointer is left out.

Recorded results hold only keys, because the sentences are Mojang's.

## Repeated tests

- What is random in vanilla too, such as mobs, is compared by distribution. The test runs `repeat` times on each side, and
  each check gives one number each time.
- The statistics are fixed: an exact two-sided Kolmogorov-Smirnov test with ties. The whole suite may fail a correct server
  once in 1000 runs. With room for 1000 checks, one check fails below p = 0.000001.

## Running by the clock

Benchmarks need a server that runs as it does for people. This part is optional.

- With the capability `run` a driver knows the request `run`, without parameters. It answers at once, and from then on
  a tick comes every 50 ms by the server's own clock, with everything that has arrived. `scene` works in between, and
  the next `step` or `reset` stops the clock.
- The test player knows `watch` with a list of `blocks`. From then on it no longer keeps events for `observe`: it
  counts the blocks that change, and for the watched ones keeps the state and `at`, a time in microseconds that is only
  good for differences. Where the player clicks is watched as well. An empty list ends it.
- `watched` returns both since the last time: `{ changes, watched: [{ pos, state, at }] }`. `act` returns `at` too.

## World generation

`mpt worldgen` compares the chunks that a server would make, without a world and without players. It talks to a
**generator**: a program that answers requests on stdin and stdout, in the same JSON lines as the test player. The process
exits when its stdin closes, and logs go to stderr. Requests come one at a time.

- `hello` with `protocol` answers like a driver, with `layers` instead of `capabilities`: the layers it can make.
  `structureSets` are the structure sets that it can make completely, `*` for every one.
- `world` with `seed`, `dimension`, `preset` and `packs` chooses the world for all later requests, and answers with its
  `minY` and `height`. `seed` is a signed 64-bit integer in decimal. `packs` are folders with data packs on top of
  vanilla's, the last one goes first. A dimension in a pack goes before the one of the preset.
  `structures` are the structure sets that are on. Without it all are off. A set that is off changes no other start, and an
  exclusion zone counts it as if it were on.
- `hashes` with `chunks`, `layers` and `threads` answers with one list for each chunk, with a hash for each layer.
- `look` with `chunk` and `layer` answers with the whole layer: `from`, `size`, `step` and `runs`. `runs` has a value and
  how often it follows, in turns: `["minecraft:stone", 60, "minecraft:air", 4]`.
- `look` with the layer `features` may also have `count`: then only the first so many features are placed.
- `features` with `chunk` answers with what each feature of this layer changed, in their order: a list of `chunk`, `step`,
  `index`, `feature`, `changed` and `blocks`. `index` is the global one within the step. `changed` counts the blocks that are not
  the same as just before the feature, and `blocks` is their hash: sorted by x, z and y, for each one x, y, z with 4 bytes and
  the 8 bytes of its state. A feature that changes nothing has a line, too. A structure whose start touches the chunk has its
  line before the features of its step, with `structure` for `feature`. Its `index` is its place among all structures of the
  step, in the order of the registry.
- `time` with `chunks` and `threads` makes these chunks up to their heightmaps as the server does, without hashes, and
  answers with `nanoseconds`. What an earlier request has made must not be used again.
- `time-square` with `chunk`, `side` and `threads` makes a square of finished chunks from this corner, and answers with the
  nanoseconds for `terrain` and `decoration`. The terrain has one more chunk on each side. Then the square is decorated in nine
  phases: phase p has the chunks where x mod 3 + 3 (z mod 3) is p, never negative, and they may run at the same time. `hash` is
  made of the blocks of the square like the layer `features`, outside of the measured time.

In a world with structures there are two more layers, before the others. They are lines of text, and `look` answers with
`lines`. The hash goes over the lines in UTF-8, with a line feed after each.

- `starts` has the structures that start in this chunk, sorted by name, each with its pieces in the order in which they are
  made. Boxes are the lowest x, y, z and then the highest. What a piece does not have is `-`.
  - `start <structure> <box>`, with the box that decides which chunks it touches: with terrain adaptation it is 12 larger.
  - `piece <type> <box> <template> <x> <y> <z> <rotation> <mirror>`. A list of templates is joined with `+`, a placed feature
    is `feature:<name>`, and nothing is `empty`. The place is the one before the rotation. Without a template, the rotation is
    the direction that the piece faces.
  - `ground <delta> <projection>` and `junction <x> <ground y> <z>` for each junction follow a piece of a jigsaw.
- `references` has the starts that touch this chunk, sorted by name, x and z: `<structure> <chunk x> <chunk z>`.

The other layers of text are also there without structures. `block-entities` is for the same 3 x 3 chunks as `features`. It
has a line for each block entity, sorted by x, z and y: `<x> <y> <z> <type> <data>`. The data is what a server would save, also
for a block that nobody has touched yet, without `id`, `x`, `y`, `z` and an empty `components`. It is written like vanilla's text of
NBT: fields sorted by name, no spaces, numbers with the letter of their type, such as
`{LootTable:"minecraft:chests/simple_dungeon",LootTableSeed:-5L}`. Nothing is rolled: a chest has its table and its seed.

`updates` is what waits in the same chunks until they are ready, sorted by x, z and y, and then by the text after them:
`<x> <y> <z> mark` for a block that then looks at its neighbours, once for each time it was marked, and
`<x> <y> <z> <block or fluid> <name> <priority>` for a scheduled tick. Vanilla forgets the delay of these ticks. The order in
which they were scheduled is not compared.

`structure-mobs` and `mobs` have a line for each entity, in the order in which it is added: `structure-mobs` what the features
of this chunk add, `mobs` what vanilla's stage for mobs adds after the features and the light of the 3 x 3 chunks, with
`spawn_mobs` on. A line is `<kind> <x> <y> <z> <yaw> <bonus> <right|left> age=<n> <name>=<value>...`, such as
`cow -7790.0 69.0 7475.0 65.31372 -0.07242604176186038 right age=0 sound_variant=moody variant=temperate`.

- Numbers are the shortest that read back as the same 32-bit float (yaw) or 64-bit double, without an exponent and with at
  least one digit after the point. Names are without `minecraft:`.
- The yaw of a `shulker` is always `0.0`, because vanilla draws it without a seed.
- `<bonus>` is the amount of the modifier `random_spawn_bonus` of `follow_range`, `-` for a mob without it. An entity that
  is not a mob has neither it nor the hand, and one without the saved field `Age` has no `age`.
- The other fields are saved ones and go in byte order of their names: `Color`, `Facing`, `HiddenGene`, `Item`, `LootTable`,
  `LootTableSeed`, `MainGene`, `RabbitType`, `Strength`, `Type`, `Variant`, `VillagerData`, `color`, `equipment`,
  `sound_variant`, `variant`, `HasLeftHorn`, `HasRightHorn`, `IsScreamingGoat`, and `IsChickenJockey` only if true. Flags are
  `true` or `false`, compounds are vanilla's text of NBT.
- A zombie of any sort also has `CanBreakDoors`, `CanPickUpLoot` and `IsBaby`. A horse also has `jump_strength`,
  `max_health` and `movement_speed`, the bases of these attributes; donkeys, mules and llamas have `max_health`.

A server that cannot make one of these four yet leaves it out of `hello`.

The other layers are boxes of values. They come in the order x, then z, then y from the bottom, with y changing fastest.
`step` is 4 for `noise-biomes`, where one value stands for 4 x 4 x 4 blocks. These are the layers, in the order in which
they are made:

| layer | values | bytes in the hash |
| --- | --- | --- |
| `noise-biomes` | names, such as `minecraft:plains` | 8, the hash of the name |
| `biomes` | the same for each block | 8 |
| `density` | the final density: the bits of the 32-bit float as a signed number. NaN is `7fc00000` | 4 |
| `substances` | what the noise and the aquifers say, before surface and carving: 0 air, 1 solid, 2 water, 3 lava. Plus 8 where a fluid has to be updated | 1 |
| `carving-mask` | 1 where a cave or canyon is carved | 1 |
| `terrain` | block states with all properties sorted by name, such as `minecraft:grass_block[snowy=false]` | 8 |
| `fluid-updates` | how often the block is marked to be updated once the chunk is ready | 1 |
| `heightmaps` | 4 values above each other for each column: `WORLD_SURFACE`, `OCEAN_FLOOR`, `MOTION_BLOCKING`, `MOTION_BLOCKING_NO_LEAVES`. Each is the y of the highest matching block, or one below the world | 4 |
| `features` | the block states of the 3 x 3 chunks around this one, 48 x 48 blocks wide, after all nine are decorated | 8 |
| `light` | the light of these 3 x 3 chunks, as if there were no others: that of blocks, plus 16 times that of the sky | 1 |

Features reach into the chunks beside their own, so their result depends on the order of the chunks. Here the order is
fixed: on fresh terrain, first the chunk with the lowest x and z, then along z, then the next x. Structures start afresh for
each request, because placing one can move its pieces.

`density` and `substances` have the height of the noise, which is less than that of the world in the Nether and the End. The
others have the height of the world.

The hash is FNV-1a with 64 bits, as 16 hexadecimal digits: it starts with `cbf29ce484222325`, and for each byte it becomes
`(hash xor byte) * 100000001b3`. Numbers go in with their lowest byte first, and so do the 8 bytes of a name's hash.

- The answer for a chunk must not depend on the chunks before it, or on the number of threads.
- Two biomes can fit a place equally well. Vanilla then takes one or the other, depending on what it searched before. No
  recorded chunk has such a place in it or in the chunks around it, and in a live comparison `mpt worldgen` leaves the chunk out.
- Where two structures shape the same ground, vanilla adds them to the density in the order of a hash table, so the last bit
  can change. A live comparison leaves such a chunk out when only the density differs, and counts it.

## Trust

- The runner compares the scene seen by a player with the requested one before the first action. A difference is
  `setup-failed`.
- The initial content of a chunk is not an event. A block change event is reported even when the state did not change,
  because sending it is visible behaviour.
- Everything an engine does not support is the error `unsupported`, never a silent success.
