package mpt.driver.mixin;

import mpt.driver.TickMarker;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.DiscardedPayload;
import net.minecraft.resources.Identifier;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(DiscardedPayload.class)
public abstract class DiscardedPayloadMixin {
    @Inject(method = "codec", at = @At("HEAD"), cancellable = true)
    private static void mpt$marker(Identifier id, int maxSize, CallbackInfoReturnable<StreamCodec<?, ?>> info) {
        if (id.equals(TickMarker.ID)) {
            info.setReturnValue(TickMarker.CODEC);
        }
    }
}
