package mpt.driver.mixin;

import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;
import mpt.driver.StoredChunks;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.storage.SimpleRegionStorage;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(SimpleRegionStorage.class)
public abstract class SimpleRegionStorageMixin {
    @Inject(
        method = "write(Lnet/minecraft/world/level/ChunkPos;Ljava/util/function/Supplier;)Ljava/util/concurrent/CompletableFuture;",
        at = @At("HEAD"))
    private void mpt$remember(
        ChunkPos pos, Supplier<CompoundTag> data, CallbackInfoReturnable<CompletableFuture<Void>> info) {
        StoredChunks.wrote((SimpleRegionStorage) (Object) this, pos);
    }
}
