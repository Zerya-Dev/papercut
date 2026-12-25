package mpt.driver.mixin;

import it.unimi.dsi.fastutil.longs.LongOpenHashSet;
import it.unimi.dsi.fastutil.longs.LongSet;
import mpt.driver.LightWork;
import net.minecraft.core.BlockPos;
import net.minecraft.server.level.ThreadedLevelLightEngine;
import net.minecraft.world.level.ChunkPos;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ThreadedLevelLightEngine.class)
public abstract class ThreadedLevelLightEngineMixin implements LightWork {
    @Unique
    private final LongSet mpt$changedChunks = new LongOpenHashSet();

    @Inject(method = "checkBlock", at = @At("HEAD"))
    private void mpt$changed(BlockPos pos, CallbackInfo info) {
        synchronized (mpt$changedChunks) {
            mpt$changedChunks.add(ChunkPos.pack(pos));
        }
    }

    @Override
    public long[] mpt$takeChangedChunks() {
        synchronized (mpt$changedChunks) {
            long[] chunks = mpt$changedChunks.toLongArray();
            mpt$changedChunks.clear();
            return chunks;
        }
    }
}
