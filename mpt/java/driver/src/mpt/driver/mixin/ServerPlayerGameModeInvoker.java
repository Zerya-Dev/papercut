package mpt.driver.mixin;

import net.minecraft.server.level.ServerPlayerGameMode;
import net.minecraft.world.level.GameType;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Invoker;

@Mixin(ServerPlayerGameMode.class)
public interface ServerPlayerGameModeInvoker {
    @Invoker("setGameModeForPlayer")
    void mpt$setMode(GameType mode, GameType previous);
}
