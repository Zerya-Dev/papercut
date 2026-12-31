# The Java half of MPT

Three programs that speak [the MPT protocol](../docs/protocol.md), and the build of the packet proxy in [`../proxy`](../proxy):

- **driver**: changes to a real vanilla server, written with Mixin, that make it tick only when it is told to.
- **player**: one process for any number of test players, built on Mojang's own packet classes. It knows nothing about
  the server except the Minecraft protocol and the marker `mpt:tick`, so it also works against Papercut.
- **generator**: vanilla's world generation as a library, for `mpt worldgen`. It starts no server and asks for no EULA.

## Usage

Needs Java 25, Node 26 and `.mc` (`just setup`).

```sh
MPT_READY=/tmp/x/ready.json mpt/java/run vanilla /tmp/x/server   # writes the ports to ready.json
mpt/java/run player                                              # JSON lines on stdin and stdout
mpt/java/run generator                                           # vanilla's chunks without a server, JSON lines again
mpt/java/run proxy help                                          # record and compare packets, also `just proxy`
mpt/java/run proxy gateway                                       # lets people join for `mpt codegen`, JSON lines again
mpt/java/run proxy-test                                          # test its questions on made-up captures, also `just proxy-test`
mpt/java/run proxy-check [folder]                                # test the proxy on real vanilla, also `just proxy-check`
mpt/java/run proxy-bench <capture>                               # what the proxy costs in time
mpt/java/run build                                               # only build, for example before many starts
mpt/java/run build player                                        # only the player, which needs no downloads
mpt/java/run build-vanilla                                       # build all, and prepare a faster start of vanilla
just driver-check -e vanilla                                     # prove on real vanilla that ticks are exact
```

`run` replaces itself with the JVM, so the pid that the runner sees is the pid of the server or the player. Logs go to
stderr; `JDK_JAVA_OPTIONS=-Dmpt.log=debug` shows more.

The code of `run` is in [`src/java`](../src/java). `run vanilla` writes `server.properties` into the work
folder, which must not be shared by two running servers. Without `MPT_READY` the driver is left out and the server is
plain vanilla.

It stops if the owner of the machine has not accepted Minecraft's EULA. In Papercut they do that with `just mc-eula`, and
no agent or script may do it for them. The record is `papercut/mc/eula-accepted.json` in the cache folder of the user,
with the time in `accepted_at` and the address of the EULA in `eula_url`.

## Build

The first start after a change builds what is missing into `build/`, which git ignores: about 5 s for the driver and
20 s for the player, most of it for its AOT cache. The names of the folders are hashes of the sources, the server jar
and the Java version, so nothing is built twice, and a lock makes parallel starts wait for one build.

Fabric is needed only while building: it applies the mixins once, and the changed classes are saved in `build/`. The
server then starts as an ordinary Java program with an AOT cache, which is made from one start of the server and takes
about 15 s more. This is what makes a start about twice as fast.

The player leaves out what it never uses. The game computes the shapes of all block states when it starts, and the
build changes one class so that it does not (`WithoutShapes.java`), which saves a third of a start. The changed class
stays in `build/`. Both JVMs use only the first compiler of the JVM (`TieredStopAtLevel=1`): the second one costs more
time than it saves in such a short life, above all on a busy machine.

Fabric Loader, Mixin (with MixinExtras) and ASM are downloaded once from `maven.fabricmc.net` and checked against the
checksums in `src/java/programs.ts`. They are not part of this repository; their licenses are Apache 2.0, MIT and BSD.

## How the driver keeps ticks exact

- The server thread waits in the driver instead of starting a tick. Everything the main loop does happens inside a step.
- Play packets are held on the network thread and counted. A step handles exactly the packets that `received` names.
- After each tick the driver waits for light and chunk loading, which vanilla finishes at a random moment.
- Chunks are sent without vanilla's pacing by the measured speed of the client.
- Keep-alives, read timeouts and the login timeout are off, because no time passes between steps.
- The marker goes through the same connection queue as every other packet, after the tick has ended.

Vanilla sends some changes one tick late: blocks changed after chunks were broadcast, for example by block events or
entities. The driver leaves that as it is, since it is visible behaviour. A piston does not tell players about the moving
piston blocks it sets, because their game makes them itself. They are sent only where something else tells players about
that position in the same tick: another change, such as a pushed lever that broke there, or the answer to a click.
Some changes are never told to players, so a player may see a block that is gone, for example a piston head. The driver
leaves that too, but `reset` sends every block that changed since the last one again.

## What `reset` does not restore

- Nether and End: once a test loads chunks there, `reset` answers `unsupported` and a new server is needed.
- Map numbers, bans, the whitelist, operators and data packs changed by commands.
- The random numbers of mobs, blocks and particles come from vanilla's unseeded source and differ in every run. Loot
  tables and `/random` start again with the seed.

## Extra methods

They serve `mpt driver` and debugging, and are not part of the protocol.

| Program | Method | Answer |
| --- | --- | --- |
| driver | `vanilla:blocks` `{from, to}` | the server's blocks that are not air, and `unsent`: positions not yet told to players |
| generator | `vanilla:traits` `{chunks, threads}` | what is special about each chunk: biomes, blocks, heights, how much is carved |
| generator | `vanilla:structures` `{chunk, radius}` | the structures that start in a square of chunks, each with the chunks that its pieces touch |
| generator | `vanilla:ties` `{chunks, threads}` | the places in and around each chunk where two biomes fit equally well |
| generator | `vanilla:spawning` `{chunks, threads}` | for each chunk, whether the stage for mobs tries at least one group there |
| player | `debug:chat` `{player, text}` | types a line into the chat |
| player | `debug:blocks` `{player}` | the blocks this player knows |
| player | `player:inventory` `{player}` | the selected hotbar slot and every item the server told this player about |
