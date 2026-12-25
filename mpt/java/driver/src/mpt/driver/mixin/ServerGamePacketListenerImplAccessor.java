package mpt.driver.mixin;

import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import net.minecraft.world.phys.Vec3;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

@Mixin(ServerGamePacketListenerImpl.class)
public interface ServerGamePacketListenerImplAccessor {
    @Accessor("player")
    void mpt$setPlayer(ServerPlayer player);

    @Accessor("awaitingTeleport")
    int mpt$teleportId();

    @Accessor("awaitingPositionFromClient")
    void mpt$setAwaitedPosition(Vec3 position);

    @Accessor("clientLoadedTimeoutTimer")
    void mpt$setClientLoadedTimeout(int ticks);

    @Accessor("waitingForRespawn")
    void mpt$setWaitingForRespawn(boolean waiting);

    @Accessor("receivedPositionThisTick")
    void mpt$setReceivedPosition(boolean received);

    @Accessor("receivedMovementThisTick")
    void mpt$setReceivedMovement(boolean received);
}
