# 0002 — One thread changes the world, and every tick can be replayed

Date: 2026-12-24 · Status: accepted

> Many of these decisions come from early research. They are probably valid, but the intent matters more than following
> every single one to the letter.

## Vision

The server is simple to reason about, behaves like vanilla and Paper, and turns a bug into a file that an agent can
replay. Content comes from data packs, and vanilla is one of them.

## Decision

### Threads

- **One thread changes the world**, in vanilla's order. A plugin gets its event at the exact point where it happens,
  as on Paper, and its answer applies at once.
- **Other threads only read the world and compute ahead**, for example spawning, mob paths and collisions. The main
  thread uses a result only if it is still valid.
- **Network, compression, light, and chunk generation and saving** run outside the main thread.
- To keep parallel regions possible later, tick code has no hidden global state, and code that decides is separate
  from code that changes the world.

### Results from other threads

- **AI, paths, collisions and spawning:** thread speed must not change the outcome. If a result is missing or
  outdated, the main thread computes the same thing itself.
- **Chunks, light and disk reads:** the main thread does not wait. The recording stores the tick in which each result
  was accepted, and the content of chunks read from disk.
- **In tests we wait** for these results too, so "advance N ticks" always gives the same world.

### Randomness

- **World generation, structures and slime chunks** come from the seed and are identical to vanilla.
- **Loot** is rolled only on the main thread, in vanilla's order, because each loot table has one random sequence for
  the whole server.
- **AI, plant growth and spawning** use a separate random source for each entity and chunk. We compare only the
  distribution of results with vanilla.
- **Seeds repeat:** the seed of each such source comes from the world seed, a secret number saved in the world and the
  number of the entity or chunk. Where that is not possible, the seed is recorded. Vanilla seeds entities by chance, so
  without this neither tests nor replays would repeat. The secret number keeps players who know the world seed from
  predicting mobs and spawning.

### Recording

- **Player input** is written before the tick that uses it, in the form it has after packet plugins.
- **Before calling a plugin** we write which plugin gets which event: its sequence number, kind and a hash of its
  content.
- **A plugin's result or change** is written before the server applies it, with the number of its event. Event results
  are written right after the call returns.
- **Changes outside events** (plugin tasks, guests from ADR 0001) are marked as such and use the same path. Changes
  from other plugin threads are written when the main thread accepts them.
- **A replay stops at the first event that does not match**, because the recorded answers no longer fit.
- The recording must survive a crash of the process. In a power cut we accept losing the last moments.
- **A thread of its own writes the file**, in order. A tick waits up to 5 ms until its input is written. While the disk
  does not answer, the first tick waits these 5 ms and the next ones do not wait. A crash in such a moment loses what
  is still in memory. In every other moment it loses nothing.
- **The recording never stops the game.** After a write error, or when 64 MiB wait for the disk, the recording ends and
  the server says so once and in `papercut status`. What is in the file stays readable, and every answer from it says
  where it ended. It does not start again, because a replay cannot skip a gap.
- **Ctrl-C waits for the disk**, and says so after half a second. A second Ctrl-C ends the server without the rest.
- **Whoever reads a running recording** asks the server first how long the file will be, and waits for that.
- A test server of MPT writes in the tick instead, since its speed does not matter and it must not lose anything.

### Snapshots

- **Every 5 minutes**, without a long pause: entities are copied between two ticks, a block section is copied only
  before it changes, and another thread writes to disk.
- **We keep the last two snapshots** and all input since the older one. After a crash this set stays until the owner
  deletes it.
- Plugin state is not saved. A replay uses the recorded plugin answers.
- A snapshot includes the state of every random source.

### State hash

- **A checksum of the world, stored in the recording.** It shows in which tick and in which part of the world two runs
  start to differ. It does not change the game.
- **One hash for each part:** blocks, entities, players with their inventories, scheduled ticks, random sources, and
  time with weather. Only state that affects the game counts, so no packets, caches or timings.
- **Only what changed is hashed again.**
- **After every tick in tests and replays.** On a normal server we start with once every 20 ticks and adjust it after a
  measurement.

### Entities

- **Our own small entity store.** An entity is a number and a set of parts, such as position, health or AI. The number
  of a removed entity stops working.
- Positions and hitboxes are in compact arrays. Blocks are outside the store.
- Entities tick one after another, in vanilla's order.

### Data

- **Data describes, Blood executes.** Blocks, items, mobs and world generation are in data packs, vanilla or custom. A
  file gives the numbers and names a behavior, and the behavior is Blood code.
- **Our format extends Mojang's data packs**, because in 26.4.1 blocks, items and mobs are defined in Java code.
- **The vanilla pack is generated locally** from Mojang's jar, loaded like any other pack and never committed.
- Names become numbers and tables when a pack is loaded, so a tick never looks anything up by name.

### Reload and restart

- **Data packs reload on a live server.** The new version is loaded and checked in the background and swapped in between
  two ticks. If it has an error, the old one stays. What only clients read, such as biomes, is not checked yet.
- **Players stay connected.** Most changes are invisible to them. Things the client must know, such as biomes and
  enchantments, show a short loading screen.
- **A removed block stays in the world** as an unknown block and works again when its pack returns.
- **A reload is part of the recording**, with the changed files. The packs from its start are not, so a recording cannot
  be repeated once they were edited.
- **Blood code changes through a fast restart**, not a swap in a running server. The vanilla pack is built once into
  one ready file, and other packs are read at every start. The goal is a start below one second without plugins.

## Why

- With one thread changing the world, plugins need no locks and see the order they expect.
- Vanilla finishes the whole tick of one entity before the next, so a system scheduler would gain nothing.
- Without the rules for threads and snapshots, a replay would depend on the speed of the machine or have no start.

## Rejected

- **Parallel regions, for now:** complex, and no help when all players are in one place. We return to them when a
  benchmark shows that this one thread is the limit.
- **One shared random source per world, as in vanilla:** spawning would go back to one thread.
- **Waiting for chunks during normal play:** it would stall the tick.
- **A full disk sync for every event:** too slow.
- **Saving plugin state in snapshots:** the recorded answers are enough for a replay.
- **Swapping Blood code in a running server:** a changed memory layout could damage the world.
- **A full ECS like Bevy:** see the order of entity ticks above.

## Consequences

- More cores do not speed up the part that changes the world.
- Two live runs may differ. Only a replay of a recording is identical.
- A replay shows what a plugin did, but not a bug inside the plugin.
- A bug that began before the older snapshot may be missing from the recording.
- After a change to world generation, old chunks stay as they are, so borders with new chunks are visible.
- A start with plugins takes longer, because the JVM and the plugins start too.
- Every new piece of state that affects the game must be added to the hash. The hash cannot show a difference in
  something it leaves out.
- The hash compares Papercut only with Papercut. MPT compares it with vanilla. An intended change in behavior also
  changes the hash.
- A recording from a normal server locates a difference to within 20 ticks, not to one tick.
- The recording does not cover a crash while a packet is decoded on a network thread, because it stores input only after
  decoding.

## Measurements

- Writing one entry from Blood with a plain `write`: 64 B about 0.22 µs, 1 KB about 0.25 µs, p99 1–2 µs, worst
  0.1–0.24 ms. The file was complete after a deliberate crash. This was without server load and without a JVM.
- With other programs writing to the same ext4 disk, a `write` of 37 bytes took up to 8.3 s, because it waits for the
  file system's journal. Three idle servers stood still at the same moment, with almost no waiting for a core.

## Open

- **Extensions written in Blood:** postponed. Nobody needs them now, so we decide later how they are added.
- **State hash cost** is not measured.
- **Snapshot cost** is not measured. If it is too high, we change the interval.
- **Start time** is not measured, with or without plugins.
- **Crashes in packet decoding:** how to catch them. Options are keeping the last raw bytes of each connection in a file
  that survives the process, and fuzzing the decoder.
