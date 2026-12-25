package mpt.driver.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import mpt.driver.Driver;
import mpt.driver.ServerInternals;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.permissions.LevelBasedPermissionSet;
import net.minecraft.server.players.NameAndId;
import net.minecraft.util.Util;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(MinecraftServer.class)
public abstract class MinecraftServerMixin implements ServerInternals {
    @Shadow
    private int tickCount;

    @Shadow
    private long nextTickTimeNanos;

    @Shadow
    public abstract boolean isRunning();

    @WrapOperation(
        method = "runServer",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/server/MinecraftServer;processPacketsAndTick(Z)V"))
    private void mpt$tickOnlyInSteps(MinecraftServer server, boolean sprinting, Operation<Void> tick) {
        Driver.of(server).tick(() -> tick.call(server, false));
    }

    @Inject(method = "waitUntilNextTick", at = @At("HEAD"), cancellable = true)
    private void mpt$neverWait(CallbackInfo info) {
        // Vanilla unloads its chunks in this wait while it stops, and would never end without it.
        if (isRunning()) {
            nextTickTimeNanos = Util.getNanos();
            info.cancel();
        }
    }

    @Inject(method = "haveTime", at = @At("HEAD"), cancellable = true)
    private void mpt$alwaysHaveTime(CallbackInfoReturnable<Boolean> info) {
        if (isRunning()) {
            info.setReturnValue(true);
        }
    }

    @Inject(method = "getProfilePermissions", at = @At("HEAD"), cancellable = true)
    private void mpt$everyoneIsOperator(NameAndId player, CallbackInfoReturnable<LevelBasedPermissionSet> info) {
        info.setReturnValue(LevelBasedPermissionSet.OWNER);
    }

    @Override
    public void mpt$setTickCount(int count) {
        tickCount = count;
    }

    @Override
    public void mpt$runWaitingTasks() {
        ((BlockableEventLoopInvoker) this).mpt$runAllTasks();
    }
}
