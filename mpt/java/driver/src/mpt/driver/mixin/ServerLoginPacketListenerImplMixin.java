package mpt.driver.mixin;

import net.minecraft.server.network.ServerLoginPacketListenerImpl;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Constant;
import org.spongepowered.asm.mixin.injection.ModifyConstant;

@Mixin(ServerLoginPacketListenerImpl.class)
public abstract class ServerLoginPacketListenerImplMixin {
    /** 600 fast ticks pass in much less than the 30 seconds that vanilla gives a client to log in. */
    @ModifyConstant(method = "tick", constant = @Constant(intValue = 600))
    private int mpt$noSlowLogin(int ticks) {
        return Integer.MAX_VALUE;
    }
}
