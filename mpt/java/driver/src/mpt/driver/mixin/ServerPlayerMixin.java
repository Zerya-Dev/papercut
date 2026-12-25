package mpt.driver.mixin;

import java.util.Set;
import mpt.driver.World;
import net.minecraft.network.chat.RemoteChatSession;
import net.minecraft.server.level.ChunkTrackingView;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.level.ServerPlayerGameMode;
import net.minecraft.util.debug.DebugSubscription;
import net.minecraft.world.level.GameType;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ServerPlayer.class)
abstract class ServerPlayerMixin {
    @Shadow @Final public ServerPlayerGameMode gameMode;
    @Shadow private RemoteChatSession chatSession;
    @Shadow private ChunkTrackingView chunkTrackingView;
    @Shadow private Set<DebugSubscription<?>> requestedDebugSubscriptions;

    /** After a reset only what belongs to the connection goes on in the new entity. */
    @Inject(method = "restoreFrom", at = @At("HEAD"), cancellable = true)
    private void mpt$startAnew(ServerPlayer old, boolean restoreAll, CallbackInfo info) {
        if (World.isResetting()) {
            var before = (ServerPlayerMixin) (Object) old;
            chatSession = before.chatSession;
            chunkTrackingView = before.chunkTrackingView;
            requestedDebugSubscriptions = before.requestedDebugSubscriptions;
            ((ServerPlayerGameModeInvoker) gameMode).mpt$setMode(GameType.CREATIVE, null);
            info.cancel();
        }
    }
}
