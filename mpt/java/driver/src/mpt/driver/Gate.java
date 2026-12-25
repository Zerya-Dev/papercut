package mpt.driver;

import net.minecraft.network.Connection;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerCommonPacketListenerImpl;

/** Holds a player's play packets on its network thread until a step names them. Mixed into {@link Connection}. */
public interface Gate {
    long mpt$received();

    boolean mpt$isOpen();

    /** Handles the packets up to this count, as if they arrived now. */
    void mpt$release(long count);

    /** Forgets what is held, and everything up to the answer to this teleport. */
    void mpt$dropUntilTeleport(int id);

    static Gate of(ServerPlayer player) {
        return ((Holder) player.connection).mpt$gate();
    }

    /** Mixed into {@link ServerCommonPacketListenerImpl}. */
    interface Holder {
        Gate mpt$gate();
    }
}
