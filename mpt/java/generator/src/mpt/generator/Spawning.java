package mpt.generator;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Holder;
import net.minecraft.server.level.WorldGenRegion;
import net.minecraft.util.StaticCache2D;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.BiomeManager;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.levelgen.Heightmap;

/** Finds chunks that are worth a comparison of their mobs, without making them. */
final class Spawning {
    private Spawning() {}

    /** Lets the game loose on an empty chunk, and sees whether it looks for a place there. */
    static boolean isTried(World world, ChunkPos pos) {
        try {
            world.generator.spawnOriginalMobs(new Bait(world, world.emptyChunk(pos)));
            return false;
        } catch (Bitten bitten) {
            return true;
        }
    }

    private static final class Bait extends WorldGenRegion {
        private final BiomeManager biomes;

        Bait(World world, ProtoChunk empty) {
            super(FakeLevel.of(world, null), StaticCache2D.create(empty.getPos().x(), empty.getPos().z(), 0,
                (x, z) -> new Decoration.Holder(empty.getPos(), empty)), Decoration.SPAWN, empty);
            biomes = new BiomeManager((x, y, z) -> world.noiseBiomes(x >> 2, z >> 2).getNoiseBiome(x, y, z),
                BiomeManager.obfuscateSeed(world.seed));
        }

        /** The chunk has no biomes, and to make them all is slow. */
        @Override
        public Holder<Biome> getBiome(int x, int y, int z) {
            return biomes.getBiome(new BlockPos(x, y, z));
        }

        /** The game asks for the height of the ground first at each place that it tries. */
        @Override
        public int getHeight(Heightmap.Types type, int x, int z) {
            throw new Bitten();
        }
    }

    private static final class Bitten extends RuntimeException {
        private Bitten() {
            super(null, null, false, false);
        }
    }
}
