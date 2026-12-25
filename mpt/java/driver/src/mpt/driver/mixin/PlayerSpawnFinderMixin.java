package mpt.driver.mixin;

import java.util.concurrent.CompletableFuture;
import mpt.driver.Driver;
import net.minecraft.server.level.PlayerSpawnFinder;
import net.minecraft.world.phys.Vec3;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(PlayerSpawnFinder.class)
public abstract class PlayerSpawnFinderMixin {
    @Inject(method = "findSpawn", at = @At("HEAD"), cancellable = true)
    private static void mpt$joiningPosition(CallbackInfoReturnable<CompletableFuture<Vec3>> info) {
        info.setReturnValue(CompletableFuture.completedFuture(Driver.JOINING_POSITION));
    }
}
