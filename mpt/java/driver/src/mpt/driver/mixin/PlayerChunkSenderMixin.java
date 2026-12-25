package mpt.driver.mixin;

import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.PlayerChunkSender;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Vanilla paces chunks by the client's measured speed, which would make their tick depend on the clock. */
@Mixin(PlayerChunkSender.class)
public abstract class PlayerChunkSenderMixin {
    @Shadow
    private float desiredChunksPerTick;

    @Shadow
    private int unacknowledgedBatches;

    @Inject(method = "sendNextChunks", at = @At("HEAD"))
    private void mpt$sendEverything(ServerPlayer player, CallbackInfo info) {
        desiredChunksPerTick = 100_000;
        unacknowledgedBatches = 0;
    }
}
