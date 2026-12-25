package mpt.driver.mixin;

import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import java.util.ArrayDeque;
import java.util.Queue;
import java.util.concurrent.locks.LockSupport;
import mpt.driver.Driver;
import mpt.driver.Gate;
import mpt.driver.HeldPacket;
import net.minecraft.network.Connection;
import net.minecraft.network.PacketListener;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ServerboundAcceptTeleportationPacket;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Connection.class)
public abstract class ConnectionMixin implements Gate {
    @Shadow
    private Channel channel;

    @Shadow
    private volatile PacketListener packetListener;

    // Only the network thread of this connection touches these fields. `received` is also read by the server thread.
    @Unique
    private final Queue<HeldPacket> mpt$held = new ArrayDeque<>();

    @Unique
    private volatile long mpt$received;

    @Unique
    private boolean mpt$releasing;

    @Unique
    private int mpt$dropUntil = -1;

    @Unique
    private ChannelHandlerContext mpt$context;

    @Shadow
    protected abstract void channelRead0(ChannelHandlerContext context, Packet<?> packet);

    @Shadow
    public abstract void exceptionCaught(ChannelHandlerContext context, Throwable cause);

    @Inject(method = "channelActive", at = @At("HEAD"))
    private void mpt$neverTimeOut(ChannelHandlerContext context, CallbackInfo info) {
        mpt$context = context;
        if (context.pipeline().get("timeout") != null) {
            context.pipeline().remove("timeout");
        }
    }

    @Inject(
        method = "channelRead0(Lio/netty/channel/ChannelHandlerContext;Lnet/minecraft/network/protocol/Packet;)V",
        at = @At("HEAD"),
        cancellable = true)
    private void mpt$hold(ChannelHandlerContext context, Packet<?> packet, CallbackInfo info) {
        if (mpt$releasing || !(packetListener instanceof ServerGamePacketListenerImpl)) {
            return;
        }
        info.cancel();
        long number = mpt$received + 1;
        if (mpt$dropUntil < 0) {
            mpt$held.add(new HeldPacket(number, packet));
        } else if (packet instanceof ServerboundAcceptTeleportationPacket answer && answer.id() == mpt$dropUntil) {
            mpt$dropUntil = -1;
        }
        mpt$received = number;
        LockSupport.unpark(Driver.serverThread());
    }

    @Override
    public boolean mpt$isOpen() {
        return channel.isOpen();
    }

    @Override
    public long mpt$received() {
        return mpt$received;
    }

    @Override
    public void mpt$release(long count) {
        mpt$onNetworkThread(() -> {
            mpt$releasing = true;
            try {
                while (!mpt$held.isEmpty() && mpt$held.peek().number() <= count) {
                    channelRead0(mpt$context, mpt$held.poll().packet());
                }
            } catch (Exception e) {
                exceptionCaught(mpt$context, e);
            } finally {
                mpt$releasing = false;
            }
        });
    }

    @Override
    public void mpt$dropUntilTeleport(int id) {
        mpt$onNetworkThread(() -> {
            mpt$held.clear();
            mpt$dropUntil = id;
        });
    }

    @Unique
    private void mpt$onNetworkThread(Runnable action) {
        channel.eventLoop().submit(action).syncUninterruptibly();
    }
}
