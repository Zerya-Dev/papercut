package mpt.driver.mixin;

import it.unimi.dsi.fastutil.objects.ObjectLinkedOpenHashSet;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import mpt.driver.Driver;
import mpt.driver.LevelInternals;
import mpt.driver.Spawning;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.BlockEventData;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(ServerLevel.class)
public abstract class ServerLevelMixin implements LevelInternals {
    @Shadow
    @Final
    private static AtomicInteger ENTITY_COUNTER;

    @Shadow
    @Final
    private ObjectLinkedOpenHashSet<BlockEventData> blockEvents;

    @Shadow
    @Final
    private List<BlockEventData> blockEventsToReschedule;

    @Shadow
    private int emptyTime;

    @Inject(method = "getSeed", at = @At("HEAD"), cancellable = true)
    private void mpt$seedOfReset(CallbackInfoReturnable<Long> info) {
        info.setReturnValue(Driver.seed());
    }

    @Inject(method = "addEntity", at = @At("RETURN"))
    private void mpt$tellSpawning(Entity entity, CallbackInfoReturnable<Boolean> info) {
        if (info.getReturnValueZ()) {
            Spawning.added(entity);
        }
    }

    @Override
    public void mpt$forgetBlockEvents() {
        blockEvents.clear();
        blockEventsToReschedule.clear();
        emptyTime = 0;
    }

    @Override
    public void mpt$setLastEntityId(int id) {
        ENTITY_COUNTER.set(id);
    }
}
