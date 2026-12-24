# 0001 — Paper plugins run in a JVM on our native world

Date: 2026-12-24 · Status: accepted

> Many of these decisions come from early research. They are probably valid, but the intent matters more than following
> every single one to the letter.

## Vision

An owner moves their plugin folder from Paper to Papercut and the server works the same, only faster. The world
belongs to Blood. Java computes only what a plugin really changes.

The target is one real set: LuckPerms, FAWE, BlueMap, Citizens, MythicMobs and ItemsAdder, then Towny and SiegeWar.

## Decision

- **One world, two kinds of brains.** Blood owns all state and computes chunks, light, network and normal mobs. A mob
  whose logic comes from a plugin is a **guest**: each tick its Java code runs against our world and we store the result.
- **Compatibility beats speed** where they conflict: a guest is slower than a native mob, but behaves as on Paper.
- **Open Bukkit Layer (OBL)** provides the Paper API inside our process. Blood implements its C interface. The
  interface is defined in `soulshale-abi` (Apache-2.0), so we use that header and its definitions. We take no other code
  from Soulshale, the server OBL was made for.
- **A light fork of OBL** in this monorepo: one folder with a pinned release and a short list of our changes, under its
  own licenses. Guests live outside that folder, in a module with its own function table. Generally useful fixes go
  upstream.
- **We update the fork weekly**, and only when the tests with the target plugins pass.
- **OBL's logic stays in Java.** We move a part of it to Blood only after a measurement shows that it is slow.
- **Plugins start on one thread.** How the world itself uses threads is decided in a separate ADR for the core.
- **A plugin "works" when it passes its scenarios**, 3 to 5 per target plugin, with the same result as on Paper. They
  are part of MPT. Starting without errors is not enough.

## Why

- Bytecode of 208 plugin jars shows three levels: Towny uses only the API, FAWE reads server internals, and Citizens
  brings 142 entity classes of its own. The first two fit OBL today. We found no place where OBL ticks a plugin's own
  entity class, so guests are ours to build.
- OBL had 53 releases in its first 27 days and serializes every call. We need to choose when to update and what to change.

## Rejected

- **Real Paper in the JVM with native parts:** the best compatibility, but the main tick stays in Java.
- **Our own Paper API, or a hard fork:** about 230,000 lines to maintain alone.
- **OBL releases without a fork:** no room for guests.

## Consequences

- "Every plugin" means every plugin on our list. Nova rewrites the server's own code and does not work.
- Fabric server mods do not work, for the same reason.
- **ItemsAdder is uncertain.** We only read the bytecode of old versions. They use server internals heavily, but we found
  no agent or mixins. If the current version rewrites the server's code, ItemsAdder fails like Nova and leaves the
  target.
- We follow one pinned Minecraft version. How to handle updates is left open on purpose.
- MPT needs a second reference next to vanilla: recordings from Paper with the plugin installed.
- Many guests can erase the speed gain. We measure 1 and 500 Citizens NPCs; if 500 are slower than on Paper, we fix that
  before starting on MythicMobs. The threshold may change after the first measurement.
- If OBL is abandoned or goes another way, we stay on the last good version and maintain it ourselves. Its GPL-3.0
  license allows that, and our interface and guests stay the same.
- Parallel plugins change the core of OBL and need a new decision.

## Order

LuckPerms → FAWE and BlueMap → Citizens as the first guest → MythicMobs → ItemsAdder, after checking a current jar.
