# Fire, air and frost

- `pkg/world/fire.blood` has the turn of a fire, `World.burn`, and the random tick of lava, `World.heat`. What burns, and how
  well, is in `Fuel`. It comes from the extracted facts of the blocks and from tags, so a new block needs no code.
- A dimension says on which blocks fire does not go out and in which biomes things burn badly, see `Climate`.
- `World.lava_sections` are the sections that may have lava. Only they get random ticks, and only in a game: tools
  reset the world without them.

## Tests

`pkg/world/recorded/burning.json` holds small scenes from vanilla, with every block that changed in every tick. The seed of
the world was set anew before each tick, so fire has to draw its random numbers in the same order.
