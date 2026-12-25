package mpt.driver.mixin;

import mpt.driver.Gate;
import net.minecraft.network.Connection;
import net.minecraft.server.network.ServerCommonPacketListenerImpl;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ServerCommonPacketListenerImpl.class)
public abstract class ServerCommonPacketListenerImplMixin implements Gate.Holder {
    @Shadow
    @Final
    protected Connection connection;

    @Override
    public Gate mpt$gate() {
        return (Gate) connection;
    }

    /** Keep-alives follow the real clock, which stands still for the game between two steps. */
    @Inject(method = "keepConnectionAlive", at = @At("HEAD"), cancellable = true)
    private void mpt$noKeepAlive(CallbackInfo info) {
        info.cancel();
    }
}
