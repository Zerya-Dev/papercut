package mpt.player;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.concurrent.CompletableFuture;
import net.minecraft.network.Connection;
import net.minecraft.network.ConnectionProtocol;
import net.minecraft.network.QueryProperties;
import net.minecraft.network.ServerConnectionDetails;
import net.minecraft.network.protocol.PacketFlow;
import net.minecraft.network.protocol.ping.ClientboundPongResponsePacket;
import net.minecraft.network.protocol.ping.ServerboundPingRequestPacket;
import net.minecraft.network.protocol.status.ClientStatusPacketListener;
import net.minecraft.network.protocol.status.ClientboundStatusResponsePacket;
import net.minecraft.network.protocol.status.ServerStatus;
import net.minecraft.network.protocol.status.ServerboundStatusRequestPacket;
import net.minecraft.server.network.EventLoopGroupHolder;

/** Asks a server what a client shows in its list of servers. */
final class ServerList {
    private static final long PING = 42;

    record Status(String minecraft, int protocol, boolean pong) {}

    static CompletableFuture<Status> ask(int port) {
        var answer = new CompletableFuture<Status>();
        var connection = new Connection(PacketFlow.CLIENTBOUND);
        var version = new ServerStatus.Version[1];
        var listener = Listener.of(ClientStatusPacketListener.class, ConnectionProtocol.STATUS, connection, "the server list", packet -> {
            switch (packet) {
                case ClientboundStatusResponsePacket p -> {
                    version[0] = p.status().version().orElse(new ServerStatus.Version("unknown", 0));
                    connection.send(new ServerboundPingRequestPacket(PING));
                }
                case ClientboundPongResponsePacket p -> answer.complete(
                    new Status(version[0].name(), version[0].protocol(), p.time() == PING));
                default -> {}
            }
        });
        var connecting = Connection.connect(
            new InetSocketAddress(InetAddress.getLoopbackAddress(), port), EventLoopGroupHolder.remote(true), connection);
        connecting.addListener(done -> {
            if (!done.isSuccess()) {
                answer.completeExceptionally(RequestError.invalid("cannot connect to port " + port + ": " + done.cause()));
                return;
            }
            var channel = connecting.channel();
            channel.closeFuture().addListener(closed ->
                answer.completeExceptionally(RequestError.invalid("the server closed the connection of the server list")));
            channel.eventLoop().execute(() -> {
                connection.initiateServerboundStatusConnection(
                    new ServerConnectionDetails("127.0.0.1", port, QueryProperties.EMPTY), listener);
                connection.send(ServerboundStatusRequestPacket.INSTANCE);
            });
        });
        return answer.whenComplete((result, error) -> connecting.channel().close());
    }

    private ServerList() {}
}
