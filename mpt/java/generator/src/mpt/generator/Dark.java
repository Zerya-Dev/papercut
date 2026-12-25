package mpt.generator;

import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.LightChunk;
import net.minecraft.world.level.chunk.LightChunkGetter;

/** Features come before light, so no chunk has any. */
record Dark(BlockGetter level) implements LightChunkGetter {
    @Override
    public LightChunk getChunkForLighting(int x, int z) {
        return null;
    }

    @Override
    public BlockGetter getLevel() {
        return level;
    }
}
