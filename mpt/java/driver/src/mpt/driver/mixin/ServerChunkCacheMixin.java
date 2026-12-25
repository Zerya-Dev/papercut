package mpt.driver.mixin;

import it.unimi.dsi.fastutil.objects.ReferenceLinkedOpenHashSet;
import it.unimi.dsi.fastutil.shorts.ShortSet;
import java.util.Set;
import mpt.driver.ChunkCache;
import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.server.level.ChunkHolder;
import net.minecraft.server.level.ServerChunkCache;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.util.profiling.InactiveProfiler;
import net.minecraft.util.profiling.ProfilerFiller;
import net.minecraft.world.level.ChunkPos;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Mutable;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ServerChunkCache.class)
public abstract class ServerChunkCacheMixin implements ChunkCache {
    @Shadow
    @Final
    @Mutable
    private Set<ChunkHolder> chunkHoldersToBroadcast;

    @Shadow
    @Final
    private ServerLevel level;

    @Shadow
    private ChunkHolder getVisibleChunkIfPresent(long key) {
        throw new AssertionError();
    }

    @Shadow
    private void broadcastChangedChunks(ProfilerFiller profiler) {}

    /** Vanilla's set is ordered by identity hash, so the same run would send chunks in another order. */
    @Inject(method = "<init>", at = @At("TAIL"))
    private void mpt$keepOrder(CallbackInfo info) {
        chunkHoldersToBroadcast = new ReferenceLinkedOpenHashSet<>();
    }

    @Override
    public void mpt$sendChanges() {
        broadcastChangedChunks(InactiveProfiler.INSTANCE);
    }

    @Override
    public boolean mpt$isUnsent(BlockPos pos) {
        ChunkHolder holder = getVisibleChunkIfPresent(ChunkPos.pack(pos));
        if (holder == null) {
            return false;
        }
        ShortSet changed = ((ChunkHolderAccessor) holder).mpt$changed()[level.getSectionIndex(pos.getY())];
        return changed != null && changed.contains(SectionPos.sectionRelativePos(pos));
    }
}
