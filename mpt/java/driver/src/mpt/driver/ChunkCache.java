package mpt.driver;

import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ServerChunkCache;
import net.minecraft.server.level.ServerLevel;

/** Mixed into {@link ServerChunkCache}. */
public interface ChunkCache {
    void mpt$sendChanges();

    boolean mpt$isUnsent(BlockPos pos);

    static ChunkCache of(ServerLevel level) {
        return (ChunkCache) level.getChunkSource();
    }
}
