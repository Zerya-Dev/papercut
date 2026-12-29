# World generation

`pkg/worldgen` turns data packs, a seed and the position of a chunk into blocks, biomes and heightmaps. It knows neither
the network nor the tick. The same seed gives the same world as vanilla, block for block, so every shortcut has to give
the same bits: a sum in another order is already another world. `pkg/rng` holds the random numbers.

## How a chunk is made

1. `Dimension.load` reads everything that does not depend on the seed. `Generator.new` adds the seed. All threads share
   both, and each thread has a `Worker` with memory of its own.
2. `Worker.generate` makes one chunk alone: where structures begin, biomes, noise, water and lava, caves, surface.
3. `Decorator.tasks` lists what stands in the chunk: in each step first the structures, then the features. Each task sees an
   `Area` of 3 x 3 chunks and may change all of them, so neighbours must not be decorated at the same time.

The material rules are asked for a block only where they can differ. `choose_programs` takes out of them what cannot happen in a
section, because of its height, its biomes and its veins. Where a rule asks a noise that depends on the height, `RuleNoises`
looks at boxes of 4 x 4 x 4 blocks: the noise at the corners says how far it can be from there inside of the box, as Perlin
noise bends only so much. What stays open is computed for 4 x 4 columns at once.

Marks and waiting ticks in a `Chunk` are for the server, which works on them once the chunk is ready.

## Add a kind

A type that is missing is left out, and its name is noted once.

- A feature: a variant of `Feature` in `feature.blood`, an arm in `FeatureLoader.read_feature` and one in `Decorator.run`.
  The code goes into the file of its topic.
- A structure: a variant of `StructureKind` and its type in `structure.blood`, a layout in `start.blood`, and the blocks in
  `structure_blocks.blood`.

Fortresses, strongholds, ocean monuments and a few others exist only as code in Minecraft. We wrote theirs by hand, from
descriptions of how the finished buildings look. No shape or template of Mojang goes into the repository.

## Compare with vanilla

`pkg/worldgen/data/` has numbers and hashes that were recorded from vanilla, never its blocks. `just build` once, then
`blood test --release pkg/worldgen --show-output` says which places are wrong. A new kind needs recorded places, too.

`pkg/generator` is the program that MPT talks to: one request in JSON per line, and an answer for each.
`just mpt worldgen` compares it with recorded hashes of vanilla, and `just mpt worldgen live --structures all` with vanilla
itself, in random worlds. [mpt/docs/writing.md](../mpt/docs/writing.md) says more.
