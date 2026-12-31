package mpt.driver.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import mpt.driver.Driver;
import mpt.driver.ServerInternals;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.permissions.LevelBasedPermissionSet;
import net.minecraft.server.players.NameAndId;
import net.minecraft.util.Util;
import net.minecraft.world.level.Level;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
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

    @Shadow
    @Final
    private Map<ResourceKey<Level>, ServerLevel> levels;

    /** Vanilla ticks the Nether and the End in an order that changes from start to start. */
    @Inject(method = "createLevels", at = @At("RETURN"))
    private void mpt$endGoesLast(CallbackInfo info) {
        ServerLevel end = levels.remove(Level.END);
        if (end != null) levels.put(Level.END, end);
    }

    @WrapOperation(
        method = "runServer",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/server/MinecraftServer;processPacketsAndTick(Z)V"))
    private void mpt$tickOnlyInSteps(MinecraftServer server, boolean sprinting, Operation<Void> tick) {
        Driver.of(server).tick(() -> tick.call(server, false));
    }

    @Unique
    private boolean mpt$preparing;

    /** At the start, vanilla loads its forced chunks in this wait. */
    @Inject(method = "prepareLevels", at = @At("HEAD"))
    private void mpt$preparingBegins(CallbackInfo info) {
        mpt$preparing = true;
    }

    @Inject(method = "prepareLevels", at = @At("RETURN"))
    private void mpt$preparingEnds(CallbackInfo info) {
        mpt$preparing = false;
    }

    @Inject(method = "waitUntilNextTick", at = @At("HEAD"), cancellable = true)
    private void mpt$neverWait(CallbackInfo info) {
        // Vanilla unloads its chunks in this wait while it stops, and would never end without it.
        if (isRunning() && !mpt$preparing) {
            nextTickTimeNanos = Util.getNanos();
            info.cancel();
        }
    }

    @Inject(method = "haveTime", at = @At("HEAD"), cancellable = true)
    private void mpt$alwaysHaveTime(CallbackInfoReturnable<Boolean> info) {
        if (isRunning() && !mpt$preparing) {
            info.setReturnValue(true);
        }
    }

    @Inject(method = "getProfilePermissions", at = @At("HEAD"), cancellable = true)
    private void mpt$everyoneIsOperator(NameAndId player, CallbackInfoReturnable<LevelBasedPermissionSet> info) {
        info.setReturnValue(mpt$rights.getOrDefault(player.id(), LevelBasedPermissionSet.OWNER));
    }

    @Unique
    private final Map<UUID, LevelBasedPermissionSet> mpt$rights = new HashMap<>();

    @Override
    public Map<UUID, LevelBasedPermissionSet> mpt$rights() {
        return mpt$rights;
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
