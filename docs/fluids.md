# Fluids

- `pkg/world/fluid.blood` moves water and lava. `World.flow_tick` is the turn of one block: it gets its new level, then
  spreads. `World.feel_fluid` and `World.watch_fluid` hear what changes beside it.
- Fluids have a queue of their own, `World.flows`. It counts its requests together with the one of the blocks, so that
  the order of a tick stays clear. Water in another block waits there as `water`.
- `Facts.intake` says what a block lets in. It comes from its family and from the tag `washed_away_by_fluids`, so a new block
  needs no code. What fluids turn into is in `Products`.
- `pkg/world/sponge.blood` takes water away again.
- `pkg/world/bucket.blood` finds where a player looks, and takes or pours.
- `pkg/entity/current.blood` pushes mobs and items. It only knows the heights in `Facts`, not the blocks.
- Chunks from the generator bring places where a fluid has to begin, see `Wakeup` and `Marks` in `pkg/world/source.blood`.
  They have their turn when the chunk runs for the first time, not when a player only sees it.

## Tests

`pkg/world/recorded/fluids.json` holds 31 small scenes with a hash of all blocks for each tick that changed something,
and the currents in some of them. `pkg/terrain/recorded/flowing.json` does the same for new chunks. Both come from vanilla.
`just mpt test fluids` plays more with a real player.

`papercut profile` shows the time of fluids as a part of its own.
