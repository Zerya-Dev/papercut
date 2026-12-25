# Flint's tests in MPT

[Flint](https://github.com/FlintTestMC/FlintBenchmark) is a suite of 1022 tests written as JSON, with expected values that
their authors wrote by hand. MPT plays them as they are, on every engine it knows. The decision is in
[ADR 4](../../docs/decisions/0004-mpt.md), section 12.

```bash
just mpt flint                         # everything on Papercut
just mpt flint slabs hopper -e vanilla # tests with "slabs" or "hopper" in their path
just mpt flint record                  # find out again which tests vanilla passes, about an hour
```

The tests share one warm server. `MPT_WORKERS` starts more. The run files are in `.mpt/runs/flint`, with the same
outcomes as our own tests, and `just mpt view` shows them as separate files that begin with `flint/`.

## Where the tests come from

- Source: <https://github.com/FlintTestMC/FlintBenchmark>, commit `da7cd451e5cab667f3ffc70d94c5cbf28d6349d9`.
  License: MIT, Copyright (c) 2025 teknostom. Their CI runs the tests on 26.3.
- `vanilla.json` quotes names and some expected values of these tests, under the same license.
- They are downloaded into `.mpt/flint` on first use, with their license, and checked against a digest. They are not in this repo.
- To move to a newer commit, change `COMMIT` and `DIGEST` in `source.ts`, then run `just mpt flint record`.
- `spec.ts` reads every spelling of the format that these tests use. A new kind of action makes a test unsupported.
- This layer is our own code. It takes nothing from Flint's viewer, which is GPL-2.0.

## What a tick means

Flint freezes the world with `/tick freeze`. In tick `T` it runs the checks, then the actions as commands, and then
`/tick step` runs one game tick. So a check at `T + 1` sees the world after exactly one game tick with the actions of `T`.

In MPT an action waits for the next step, and that step handles it before the game tick. So both mean the same thing:

| Flint | MPT |
| --- | --- |
| actions at `T` | sent before a step |
| the game tick between `T` and `T + 1` | the step |
| checks at `T + 1` | read after that step, before the next actions are sent |

Vanilla agrees. All 118 redstone tests under 10,000 ticks pass when the checks are read at their own tick. Read one tick
earlier, 60 of them fail, and one tick later, 19 fail. (24 December 2026, one run each on 26.4.1.)

## Two ways to play a test

**With `/tick freeze`**, when the engine has it. This is what Flint does itself. While the game is frozen, a step of the driver
handles packets and commands but no game tick passes. MPT uses such steps where Flint waits for an answer:

- after a block changes and before the next one, because a crop looks at the light that the change before it let in;
- before a click, because a player has to accept a teleport and see the blocks first;
- after `/tick step`, because vanilla sends some changes one tick late.

**Without `/tick`**, for Papercut and others. One step is one tick, a teleport is a move of the player, `/fill` becomes many
`/setblock`, and an item for a creative player is taken from the creative inventory. Some tests need the frozen world, for
example to place a block, click it and place another one in the same tick. Vanilla shows which: it plays every test this way
too, and what it does not pass is under `needsFreeze` in `vanilla.json`. Such a test is unsupported on an engine without
`/tick freeze`, because a failure would say nothing about the engine.

## Which tests count

`vanilla.json` is written by `just mpt flint record`. It plays every test on 5 fresh servers with `/tick freeze` and on 3
without, each time in another order. The five tests that run for more than 10,000 ticks are played once per way.

| | Tests | |
| --- | --- | --- |
| pass every time | 1018 | They count. |
| `outdated` | 1 | Vanilla itself does not pass it. It does not count and does not run on other engines. |
| `unsupported` | 3 | MPT cannot play it: two click an entity, one builds up to the world's height limit, which a scene is 64 blocks closer to. |
| `needsFreeze` | 58 of the 1018 | Not run on an engine without `/tick freeze`. |

The outdated test is `items/flint_and_steel/flint_and_steel_dispenser_blocked_target_still_takes_damage`. It expects
that a dispenser damages its flint and steel even when there is nothing to light. Flint's CI checks that on 26.3. In 26.4.1
`IgniteDispenseBehavior` damages it only after it lit something, and the test failed in all 5 runs.

Before calling a test outdated, look for a mistake in this layer. Vanilla first failed some more tests, and every time the layer
was wrong:

- Crops broke, because all commands of a tick arrived at once and the light had not changed yet.
- A player in a hole one block high looked out of a standing player's eyes. The game makes that player crawl.
- Some tests compare the UUID of the player, so the player needs the name that Flint uses.
- The server disconnected a survival player who stood in the air, until `allow-flight` was on.
- Some tests count dropped items, which MPT turns off for its own scenes. The layer turns them on again.
- One test gives the player zero pieces of air, which `/item` refuses. The layer now empties the slot.

A command that an engine refuses makes the test unsupported, with the answer of the engine as the reason. It never passes.

## Limits

- Many tests check that nothing happens. A server that only stores blocks passes some of these, so look at the failures
  and not at the share of passed tests.
- The checks see what the test player sees, except for data of blocks and entities, which comes from `/data get`.
- Without `/tick freeze` the player walks where Flint teleports. Vanilla stops that player at blocks in between, which is
  why several placement tests are under `needsFreeze`.
- A click hits the first block under the crosshair, never an entity.
- Tests that check game time read the clock of the day with `/time query`.
