# Fire, air and frost

- `pkg/world/fire.blood` has the turn of a fire, `World.burn`, and the random tick of lava, `World.heat`. What burns, and how
  well, is in `Fuel`. It comes from the extracted facts of the blocks and from tags, so a new block needs no code.
- A dimension says on which blocks fire does not go out and in which biomes things burn badly, see `Climate`.
- `World.restless` are the sections that may have lava or farmland. Only they get random ticks, and only in a game:
  tools reset the world without them.
- `pkg/entity/plight.blood` has the counters for flames, air and frost of a mob, a player, an item or an orb, and nothing of the
  world. Movement collects what was touched in two `Touched`, for where the way began and for the rest;
  `Plight.feel` says what comes of them, one after the other.
- Mobs, items and orbs call it themselves. For players `World.suffer` and `World.meet_blocks` do, in `pkg/world/plight.blood`.
- `Sight` is what clients know of it, and of his health.
- `pkg/world/lighting.blood`: what flint and steel, fire charges, shovels and buckets of powder snow do to a block.

## Measure

`blood run --release measure.main -- fire 100` burns 10,000 fires, and a pile of 100,000 planks.

## Tests

`pkg/world/recorded/burning.json` holds small scenes from vanilla, with every block that changed in every tick. The seed of
the world was set anew before each tick, so fire has to draw its random numbers in the same order. The scenes with a
player or a cow hold the counters after every tick.
