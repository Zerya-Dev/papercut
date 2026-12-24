# 0003 — A toolset that lets agents work with the server

Date: 2026-12-24 · Status: accepted

> Many of these decisions come from early research. They are probably valid, but the intent matters more than following
> every single one to the letter.

## Vision

Agents write most of Papercut. They develop fast only when they can interact with the server themselves: run it,
change it, look inside and see the result at once, without guessing or waiting for a person.

So we build the tools first, as one set:

- **Scenes:** build a small situation, act as a player and see what happens, on Papercut or on vanilla.
- **Live control:** pause the server, step a number of ticks, place blocks, spawn entities, run commands, and ask
  about a block, an entity or a queue.
- **Scene viewer, for people:** a developer opens a scene, watches it and steps through its ticks. It is MPT's viewer.
  Agents mostly work with text.
- **Recording and replay:** go back to any recorded tick and find the first difference. After a crash, see what led to
  it.
- **Packet proxy:** see, save and compare the traffic between a client and vanilla, Paper or Papercut.
- **Monitoring and profiler**, like spark but for the whole server: tick times, and how often and how long each tick
  phase, entity type, block type, plugin and event runs. The owner can open the same data as a timeline in Perfetto.
- **Benchmarks:** see whether a change made the server slower.

## Decision

- **Recordings are the base.** The server records the inputs of every tick. The same commands question a recording and
  a running server.
- **One command-line tool, no MCP.** It answers in short text, so it works for every agent, in scripts, in CI and in
  the owner's terminal.
- **MPT is the shared protocol.** Driving the server and writing scenes, actions and probes work the same way
  everywhere, also when debugging. MPT does not depend on Papercut.
- **Scenes are also for exploring.** An agent can save a scene and run it on vanilla and on Papercut to see how
  something behaves, without an expected result.
- **Live control is off by default** on a normal server, because it gives full power over it. When turned on, it works
  only from the same machine.
- **Tools read packets with Mojang's classes** from the server jar. Only the server uses our own packet code.

## Why

- A recording shows the same failure to every agent. A live server may never show it again.
- With one format there is less to learn, and a scene that found a bug can become a test.
- Mojang's classes reveal mistakes in our packet code, and they fit a new Minecraft version from its release day.

## Rejected

- **Live inspection first, recordings later:** agents would keep guessing at bugs that are hard to repeat.
- **MCP:** a command-line tool covers the same needs.
- **Our own scene format, or data packs as the main format:** a second format to learn. Running data pack tests also
  needs commands and structures in the server first.
- **A packet decoder shared with the server:** it would hide the mistakes they have in common.

## Consequences

- Replay depends on the core: what is recorded, when, and the world snapshots. The core ADR decides that.
- Changes made by tools, such as a placed block, a spawned entity, a command or a tick step, are inputs too. They go
  into the recording the same way as all others, or replay would give a different result.
- Replay does not run plugins, it feeds their recorded answers. A bug inside a plugin cannot be reproduced this way,
  and the tool has to say so.
- After a code change the server may send a different event than the recorded one, so the recorded answer no longer
  fits. Replay stops at the first event that does not match and says so. A fix is proven by a scene, not by replay
  alone.
- Tools that read packets need Java.
- Running scenes on vanilla needs the Minecraft EULA, which only the owner can accept. Daily tests do not run vanilla.

## Order

1. **Act and record:** scenes, live control, recordings and simple tick times.
2. **See:** the scene viewer, the packet proxy and the full profiler, for people as well as agents.

The first step gives agents a working loop, and the second one shows what the first one produces.

## Measured

On one developer machine, without a real server or client traffic:

- **Mojang's classes work without starting a server** (26.4.1). We rebuilt 34 registries from configuration packets
  alone, then read an enchanted item, entity data and a chunk. A cut packet raised an error. The whole program took
  about 4 s. We did not try every packet type.
- **`blood bench --compare` gives no verdict.** It accepted code that was 30% slower (exit code 0), so we need our own
  check.
- **Recording is cheap in Blood.** One `write` per entry takes about 0.22 µs for 64 bytes and 0.25 µs for 1 KB, at
  worst 0.24 ms. After a deliberate crash the file was complete.

To measure in wave 1:

- the cost of a world snapshot, at the tick boundary and when copying sections before they change
- the disk size of two snapshots with 5 to 10 minutes of inputs
- recording under load and with the JVM
- how long replay takes from the older snapshot to the crash

## Open

- The name of the command-line tool. `pc` is rejected.
- Whether a second agent reviews core and game logic changes by running the tests, adding cases and breaking the code
  on purpose.
- Which checks run after each change, before a pull request and at night.
