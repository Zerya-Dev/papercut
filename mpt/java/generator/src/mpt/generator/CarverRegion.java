package mpt.generator;

import net.minecraft.server.level.WorldGenRegion;
import net.minecraft.world.level.chunk.ChunkAccess;

/**
 * The chunks around one that is made. Each remembers which caves its biome has, so that its neighbours do not search for
 * the biome again. A real region needs a server, so this one skips the constructor.
 */
final class CarverRegion extends WorldGenRegion {
    private World world;

    private CarverRegion() {
        super(null, null, null, null);
    }

    static CarverRegion of(World world) {
        var region = Hidden.withoutConstructor(CarverRegion.class);
        region.world = world;
        return region;
    }

    @Override
    public ChunkAccess getChunk(int x, int z) {
        return world.carverChunk(x, z);
    }
}
