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
- `use-ahead` looks for the block with Mojang's shapes, in the blocks this player knows. Buckets are used without a block,
  because they look for fluids themselves. Entities do not stop the look, `interact` clicks on one by its name.
- Clicks carry a number, and the server acknowledges them after it has sent the changes of blocks. Until then a client
  shows its own guess. The probe `acknowledged` holds what the player had been told about the block at that moment.
- `player:received` lists what breaks these rules although it can be read: a chunk that comes twice or was never there, a
  wrong count of blocks, light for other sections than announced, an entity that appears twice. `reset` empties the list.
- `player:send` sends bytes as packets, broken ones too. They count in `sent`.
- Test players are operators, so the action `command` can do anything.
- Requests for different players may be in flight together. Answers carry the `id` and come in any order.
- A server that does not know what an item does lists it in its capabilities, for example `no-item:water_bucket`. A test
  that holds it is then `unsupported`, instead of a click that silently does nothing.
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
- `seed` is a signed 64-bit integer in decimal.
- It stays noon and clear: the rules `advance_time`, `advance_weather` and `spawn_mobs` are off, and so is
  `show_advancement_messages`. So is `block_drops`, because dropped items fly in a random direction, may press a plate or
  a tripwire, and would make the same scene end differently. `random_tick_speed` is 0, or leaves would decay and crops
  grow by chance. A test that needs drops or random ticks turns the rule on with a command.
  Everything else has vanilla's default value.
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
- Items are written as in the command `give`: `diamond_sword[damage=5]`, without the prefix `minecraft:`.
- The player has no physics. It is not pushed and does not fall.
- An entity that moves is told every few ticks. `steps` in such a `move` are the places in between, when the server sent
  them. `ground` is only there when it changed, and `velocity` is what the server said last, not what one could work out.
- `state` tells health, age and variant when they change. What nobody told has its usual value.
- `refused` means that the server put the player back after a `move`. The runner ends the test there, because the rest of
  it would happen in the wrong place. It goes on when the last `move` of this player has `mayBeRefused`.

## Changing the world during a test

- `spawn` adds an entity between two ticks, with nothing random: like `summon` with data, so a zombie is an adult without
  equipment. `data` is written as in that command.
- With the capability `seeded-mobs`, `spawn` takes `seed`, a signed 64-bit integer in decimal. It is set as the last thing
  of the birth, on the entity's own random numbers, like `setSeed` of Java's `Random`. What it does afterwards is then the
  same on every server that draws the same numbers in the same order. The random numbers of the world stay as they are.
- `give` puts items into a slot of the player, without a sound or a message, as the command `item replace` does.
- `connect` handles logins and sends a new player the world without a tick of the game. The runner repeats it until `join`
  answers, and then steps one tick, because the server ignores a newcomer's hands until it has confirmed its position.
- `leave` answers when the server has closed the connection. The player is gone in the next tick.
- `stop` answers, then saves everything and ends the process with code 0. The runner starts the same command again in the
  same folder with `MPT_RESTARTED=1` and a new `MPT_READY`. The server then keeps the world it finds, with its rules and
  time. Its ticks count from 0 again, and the runner adds them to the old ones. Nobody is in the world after a restart,
  and the server is not used for another test.

## Inside entities

With the capability `entities` a driver knows the request `entities`, without parameters, between two ticks. It changes
nothing and answers `{ entities: [...] }`, everything but players by rising id. This finds out in which tick a mob takes
another way, and why.

- The fields are in `InnerEntity` in [`src/protocol.ts`](../src/protocol.ts). A field that a server cannot tell is left out.
  `path` is `null` when there is none.
- Doubles have all their digits. Floats are widened to a double first: 0.2 is `0.20000000298023224`.
- `random` is the state of 48 bits after the last draw, not the seed that would lead to it.
- The names of `goals` are those of vanilla in small letters, with `stroll` for every walk without an aim and
  `look_around` for looking at nothing.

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

## Trust

- The runner compares the scene seen by a player with the requested one before the first action. A difference is
  `setup-failed`.
- The initial content of a chunk is not an event. A block change event is reported even when the state did not change,
  because sending it is visible behaviour.
- Everything an engine does not support is the error `unsupported`, never a silent success.
