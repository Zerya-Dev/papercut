# Papercut

A Minecraft server written in Blood (`workspace.blood` + one `package.blood` per package).

- `app`: the program. `pkg/world`: state, tick, recording. `pkg/net`: packets and connections. They meet only through
  the types in `pkg/world/contract.blood`. `pkg/driver`: MPT and live control of a server. `pkg/tool`: the commands.
  `pkg/dev`: what the justfile runs for you while you develop, not a part of the server.
- `pkg/pack`: finds data packs and says which of their files count. It knows nothing about blocks.
- `pkg/nbt`: the format of saved worlds, of structures and of some data in packets, also as text in commands.
- `pkg/save`: worlds and players on the disk, in vanilla's format. One thread writes, and everything that it writes together
  is from one tick.
- `pkg/item`: items, bags and loot tables, without a world around them.
- `pkg/worldgen`: makes chunks from data packs and a seed, see [docs/world-generation.md](docs/world-generation.md).
  `pkg/generator` is the program with which MPT compares them, `pkg/rng` the random numbers. `pkg/terrain` makes them for a
  server, see [docs/chunks.md](docs/chunks.md).
- Redstone wire is in `pkg/world`, see [docs/redstone-wire.md](docs/redstone-wire.md).
- Water and lava are in `pkg/world`, see [docs/fluids.md](docs/fluids.md).
- Fire, air and frost are in `pkg/world` and `pkg/entity`, see [docs/burning.md](docs/burning.md).
- `pkg/entity`: mobs, without a world around them, see [docs/entities.md](docs/entities.md).
- `packs/papercut`: our own data pack, which says what each block and mob does, see [docs/data-packs.md](docs/data-packs.md).
- `mpt/`: the test suite for any Minecraft server, under MIT. It never depends on the rest. Its parts meet in
  `mpt/docs/protocol.md` and `mpt/src/protocol.ts`.
- `pkg/light`: the light of blocks and of the sky, without a server around it.
- `pkg/extractor`: gets everything we need out of Minecraft, see [docs/extractor.md](docs/extractor.md).
- The founding decisions are in `docs/decisions/`.

- `blood guide` prints the syntax and core rules, `blood guide std` the standard library signatures,
  `blood guide list` all topics.
- `just mpt-test [file]` builds Papercut and compares it with what vanilla did. `just mpt explore <file> -e vanilla
  -e papercut` shows how a scene behaves on both, without an expected result. `just mpt --help` lists the rest.
- `just mpt why "<part of the name>"` says why a test fails, what Papercut did to that block, and what to run next.
- While you develop, use `just mpt-watch`: about 3 s after a save it has built Papercut and compared all scenes that the
  file concerns. In the background, `just mpt-watch --once-changed` waits for your next change and ends with its result.
- `just mpt live start -e vanilla -e papercut` keeps both running, and then each `just mpt live <operation>` tries one
  thing on both and says where they first differ. `just mpt live save <file>` makes a test of it.
- `just mpt schematic <file>` shows what a `.schem`, `.litematic` or structure `.nbt` holds and makes a test of it.
  `mpt explore`, `mpt live load` and `mpt view` take such a file too.
- `just mpt codegen [name]` is for people: they join with the normal game and play, and get a test of it.
- Read `mpt/docs/writing.md` before you write a scene. `just mpt fuzz` looks for differences from vanilla by itself.
- `mpt/engines/papercut.unsupported.txt` lists the tests that need what Papercut does not have yet. Take a test off when it
  passes, and never add one to get a green run.
- `just` lists the recipes. Run `just ci` once before you finish, `just net-check` too after edits in `pkg/net`,
  `just proxy-test` after edits in `mpt/proxy` and `just saving-check` after edits to how worlds are saved: CI on GitHub
  runs the parts of `just ci`, but none of these.
  `just ci` leaves out MPT's own tests if they passed here with the same files, `just mpt-check` always runs them.
  `just doctor` says what is missing.
- Heavy commands take turns over all worktrees, two at a time: `ci`, `mpt-check`, `mpt-calibrate`, `bench`,
  `mpt-bench` and recording. One that waits says for what. Do not start it again, and give it time or run it in the
  background. `PAPERCUT_SLOTS=3` changes the number, 0 turns the queue off. `just mpt-test` never waits.

## Looking into a server

- `papercut --control` starts a server that tools may control; the owner decides that, it is off by default.
- `papercut help` lists the commands. The same ones look at the running server, at an earlier tick of it (`--tick N`) and
  at a recording (`--recording FILE`); `pause`, `step`, `place` and `resume` control the server.
- `papercut profile` shows where ticks spend their time, on a running server or on a recording. `--timeline FILE` writes
  every piece of work for Perfetto. It also counts what each part asks the heap for.
- `papercut memory` shows what holds the memory of a running server, and what rises steadily, which needs two minutes.
- `just profile` names the functions that take the time of a tick, from the newest recording or another one;
  `--callers NAME` shows how a tick gets there, `--memory` shows the lines that ask the heap for memory.
  [docs/profiling.md](docs/profiling.md) says what these numbers mean and what they cannot tell.
- `just bench` says whether the working tree is slower than HEAD, `just bench A B` compares two commits. Exit status 1 means
  slower. It works on a busy machine, `blood bench --compare` gives no verdict.
- A found bug becomes a test: `papercut export --tick FROM TO --area X Y Z X Y Z` writes a run file of MPT, which
  `just mpt replay .papercut/run.json -e vanilla` plays on vanilla. `papercut inputs` and `changes` find the ticks.
- After a crash: `papercut status --recording FILE`, then `inputs`, `changes` and `diff`. The recording of a server is in
  `.papercut/`, the one of an MPT run next to its `MPT_READY` file. It has the names of players, what they
  write and what they carry, so nobody but the owner of the server may pass one on.
- `just proxy` shows what a server really sends. Reach for it when a client misbehaves although the MPT events are equal,
  or before writing a packet: `just proxy explore <file> -t <name> -e vanilla-recorded -e papercut-recorded --name try`
  records both, `just proxy compare vanilla-try papercut-try --test joining` compares joining, `--test <name>` a test.
  With `--baseline <file>` only differences that the file does not accept fail; `--accept "<why>"` adds them to it.
- `just events-check` compares the sounds, block events and level events of vanilla and Papercut in
  `mpt/proxy/events.test.ts`. MPT itself does not see them. It starts a Minecraft server, so it is not part of `just ci`:
  run it after a change of what blocks do, and give a block that sounds a scene there.

## Minecraft source and data

`just setup` puts the pinned version (`.minecraft-version`) in `.mc`, shared by all worktrees and read-only:
`.mc/src` is the decompiled Java and vanilla data pack, `.mc/generated` the data generator output.

- A packet's codec: `rg -A8 'STREAM_CODEC =' .mc/src/net/minecraft/network/protocol/game/ServerboundUseItemOnPacket.java`.
  Its id: `jq '.play.serverbound["minecraft:use_item_on"]' .mc/generated/reports/packets.json`.
  The packets that we use are described in `pkg/net/packets.blood`.
- A block's behaviour: `rg -A6 'Block LEVER =' .mc/src/net/minecraft/world/level/block/Blocks.java` names the class,
  here `LeverBlock.java` in the same folder. Its states: `jq '."minecraft:lever"' .mc/generated/reports/blocks.json`.
- A registry: `jq '."minecraft:block_entity_type".entries' .mc/generated/reports/registries.json`.
  Data-driven ones (biomes, enchantments) are files in `.mc/generated/data/minecraft/`.
- What none of these files say (light, fluids, sounds of a block state) is in `.papercut/minecraft`, after a `just build`.

Minecraft is not open source. Read these files, but never commit them, copy code or data from them into the
repo, or translate them line by line. `just guard` catches obvious cases only.

Never accept the Minecraft EULA: only the owner runs `just mc-eula`. Before starting a Minecraft server, follow
[docs/extractor.md](docs/extractor.md), which also covers `just mc-diff` and the cache.

## Comments

Comments are the exception, not the default. Write code that does not need them:
clear names, small functions, explicit types.

Only add a comment when it carries context the code cannot:

- a non-obvious _why_: a workaround, an accepted trade-off, an ordering constraint, a bug it avoids;
- a pointer to something outside the file;
- a deliberate seam or TODO with the milestone that closes it.

Do not restate signatures, narrate the next line, describe history or justify the expected choice.
Two lines is usually enough; longer explanations belong in `docs/`.
