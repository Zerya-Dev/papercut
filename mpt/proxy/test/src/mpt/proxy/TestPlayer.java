package mpt.proxy;

import io.netty.buffer.ByteBuf;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.io.IOException;
import java.net.InetAddress;
import java.net.Socket;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.function.BooleanSupplier;
import java.util.zip.Deflater;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.ProtocolInfo;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.common.ClientboundKeepAlivePacket;
import net.minecraft.network.protocol.common.ClientboundPingPacket;
import net.minecraft.network.protocol.common.ServerboundClientInformationPacket;
import net.minecraft.network.protocol.common.ServerboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.ServerboundKeepAlivePacket;
import net.minecraft.network.protocol.common.ServerboundPongPacket;
import net.minecraft.network.protocol.common.custom.BrandPayload;
import net.minecraft.network.protocol.configuration.ClientboundFinishConfigurationPacket;
import net.minecraft.network.protocol.configuration.ClientboundSelectKnownPacks;
import net.minecraft.network.protocol.configuration.ConfigurationProtocols;
import net.minecraft.network.protocol.configuration.ServerboundFinishConfigurationPacket;
import net.minecraft.network.protocol.configuration.ServerboundSelectKnownPacks;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.network.protocol.game.ClientboundBlockChangedAckPacket;
import net.minecraft.network.protocol.game.ClientboundChunkBatchFinishedPacket;
import net.minecraft.network.protocol.game.ClientboundLevelChunkWithLightPacket;
import net.minecraft.network.protocol.game.ClientboundPlayerPositionPacket;
import net.minecraft.network.protocol.game.ClientboundRespawnPacket;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.network.protocol.game.ServerboundAcceptTeleportationPacket;
import net.minecraft.network.protocol.game.ServerboundChunkBatchReceivedPacket;
import net.minecraft.network.protocol.game.ServerboundClientTickEndPacket;
import net.minecraft.network.protocol.game.ServerboundMovePlayerPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerLoadedPacket;
import net.minecraft.network.protocol.handshake.ClientIntent;
import net.minecraft.network.protocol.handshake.ClientIntentionPacket;
import net.minecraft.network.protocol.handshake.HandshakeProtocols;
import net.minecraft.network.protocol.login.ClientboundLoginFinishedPacket;
import net.minecraft.network.protocol.login.LoginProtocols;
import net.minecraft.network.protocol.login.ServerboundHelloPacket;
import net.minecraft.network.protocol.login.ServerboundLoginAcknowledgedPacket;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.level.ClientInformation;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.PositionMoveRotation;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.Level;
import net.minecraft.world.phys.Vec3;

/** Just enough of a client to stay connected and act. Packets that it cannot read do not stop it. */
final class TestPlayer implements AutoCloseable {
    private static final int TIMEOUT_MILLIS = 30_000;
    private static final int VIEW_DISTANCE = 8;

    private final Socket socket;
    private final Session session = new Session();
    private final Frames frames = new Frames();
    private final ConcurrentLinkedQueue<Integer> acknowledged = new ConcurrentLinkedQueue<>();
    private final boolean knowsVanilla;
    private ProtocolInfo<?> protocol = HandshakeProtocols.SERVERBOUND;
    private Vec3 position = Vec3.ZERO;
    private boolean loadedSent;
    private boolean moved;
    private int sequence;
    volatile boolean playing;
    volatile int chunks;
    volatile int villager = -1;
    volatile ResourceKey<Level> dimension;
    final Set<ChunkPos> around = ConcurrentHashMap.newKeySet();
    volatile int unreadable;
    volatile String failure;

    TestPlayer(int port, String name, boolean knowsVanilla) throws IOException {
        this.knowsVanilla = knowsVanilla;
        socket = new Socket(InetAddress.getLoopbackAddress(), port);
        socket.setTcpNoDelay(true);
        send(new ClientIntentionPacket(SharedConstants.getCurrentVersion().protocolVersion(), "localhost", port, ClientIntent.LOGIN));
        protocol = LoginProtocols.SERVERBOUND;
        send(new ServerboundHelloPacket(name, new UUID(0, 0)));
        Thread.ofPlatform().daemon().start(this::read);
        Thread.ofPlatform().daemon().start(this::tick);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    synchronized void send(Packet<?> packet) {
        ByteBuf buffer = Unpooled.buffer();
        ((ProtocolInfo) protocol).codec().encode(buffer, packet);
        byte[] bytes = ByteBufUtil.getBytes(buffer);
        sendFrame(frame(bytes, session.compressed(Direction.TO_SERVER)));
        session.decode(Direction.TO_SERVER, bytes);
    }

    synchronized void sendFrame(byte[] frame) {
        try {
            socket.getOutputStream().write(frame);
        } catch (IOException e) {
            failure = "cannot send: " + e.getMessage();
        }
    }

    static int id(ProtocolInfo.DetailsProvider protocol, String name) {
        int[] found = {-1};
        protocol.details().listPackets((type, id) -> found[0] = type.id().getPath().equals(name) ? id : found[0]);
        return found[0];
    }

    static byte[] frame(byte[] packet, boolean compressed) {
        FriendlyByteBuf body = new FriendlyByteBuf(Unpooled.buffer());
        if (compressed && packet.length >= 256) {
            Deflater deflater = new Deflater();
            deflater.setInput(packet);
            deflater.finish();
            byte[] out = new byte[packet.length + 64];
            body.writeVarInt(packet.length).writeBytes(out, 0, deflater.deflate(out));
            deflater.end();
        } else {
            if (compressed) {
                body.writeVarInt(0);
            }
            body.writeBytes(packet);
        }
        FriendlyByteBuf frame = new FriendlyByteBuf(Unpooled.buffer());
        frame.writeVarInt(body.readableBytes()).writeBytes(body);
        return ByteBufUtil.getBytes(frame);
    }

    private void read() {
        byte[] buffer = new byte[1 << 16];
        try {
            for (int count; (count = socket.getInputStream().read(buffer)) > 0; ) {
                frames.feed(java.util.Arrays.copyOf(buffer, count));
                while (true) {
                    if (session.compressed(Direction.TO_CLIENT)) {
                        frames.compress();
                    }
                    Frames.Frame frame = frames.next();
                    if (frame == null) {
                        break;
                    }
                    Packet<?> packet = decode(frame);
                    if (packet == null) {
                        unreadable++;
                    } else {
                        handle(packet);
                    }
                }
            }
            failure = "the server closed the connection";
        } catch (IOException | Frames.FramingLost e) {
            failure = "connection: " + e.getMessage();
        } catch (RuntimeException e) {
            e.printStackTrace();
            failure = e.toString();
        }
        playing = false;
    }

    private synchronized Packet<?> decode(Frames.Frame frame) {
        return frame.error() != null ? null : session.decode(Direction.TO_CLIENT, frame.packet()).packet();
    }

    private void handle(Packet<?> packet) {
        switch (packet) {
            case ClientboundLoginFinishedPacket ignored -> switchTo(ServerboundLoginAcknowledgedPacket.INSTANCE, ConfigurationProtocols.SERVERBOUND, () -> {
                send(new ServerboundCustomPayloadPacket(new BrandPayload("mpt")));
                send(new ServerboundClientInformationPacket(information()));
            });
            case ClientboundSelectKnownPacks packs -> send(new ServerboundSelectKnownPacks(knowsVanilla ? packs.knownPacks() : List.of()));
            case ClientboundFinishConfigurationPacket ignored ->
                    switchTo(ServerboundFinishConfigurationPacket.INSTANCE, GameProtocols.SERVERBOUND_TEMPLATE.bind(
                            RegistryFriendlyByteBuf.decorator(session.registries().access()), new GameProtocols.Context() {
                                @Override
                                public boolean hasInfiniteMaterials() {
                                    return true;
                                }

                                @Override
                                public boolean canUseCommandBlocks() {
                                    return true;
                                }
                            }), () -> {});
            case ClientboundKeepAlivePacket alive -> send(new ServerboundKeepAlivePacket(alive.getId()));
            case ClientboundPingPacket ping -> send(new ServerboundPongPacket(ping.getId()));
            case ClientboundLevelChunkWithLightPacket chunk -> {
                chunks++;
                around.add(new ChunkPos(chunk.x(), chunk.z()));
            }
            case ClientboundRespawnPacket respawn -> {
                around.clear();
                dimension = respawn.commonPlayerSpawnInfo().dimension();
            }
            case ClientboundAddEntityPacket entity when entity.getType() == EntityTypes.VILLAGER -> villager = entity.getId();
            case ClientboundChunkBatchFinishedPacket ignored -> send(new ServerboundChunkBatchReceivedPacket(64));
            case ClientboundBlockChangedAckPacket ack -> acknowledged.add(ack.sequence());
            case ClientboundPlayerPositionPacket teleport -> {
                PositionMoveRotation now = new PositionMoveRotation(position, Vec3.ZERO, 0, 0);
                PositionMoveRotation next = PositionMoveRotation.calculateAbsolute(now, teleport.change(), teleport.relatives());
                Vec3 to = next.position();
                synchronized (this) {
                    position = to;
                    moved = false;
                    send(new ServerboundAcceptTeleportationPacket(teleport.id(), to.x, to.y, to.z, next.yRot(), next.xRot()));
                    playing = true;
                }
            }
            default -> {}
        }
    }

    private synchronized void switchTo(Packet<?> last, ProtocolInfo<?> next, Runnable first) {
        send(last);
        protocol = next;
        first.run();
    }

    private static ClientInformation information() {
        ClientInformation d = ClientInformation.createDefault();
        return new ClientInformation(d.language(), VIEW_DISTANCE, d.chatVisibility(), d.chatColors(), d.modelCustomisation(), d.mainHand(),
                d.textFilteringEnabled(), d.allowsListing(), d.particleStatus());
    }

    private void tick() {
        while (failure == null) {
            synchronized (this) {
                if (playing) {
                    if (!loadedSent && chunks > 0) {
                        send(new ServerboundPlayerLoadedPacket());
                        loadedSent = true;
                    }
                    if (moved) {
                        send(new ServerboundMovePlayerPacket.Pos(position, false, false));
                        moved = false;
                    }
                    send(new ServerboundClientTickEndPacket());
                }
            }
            sleep(50);
        }
    }

    /** Vanilla kicks a client that moves twice between two ends of its tick, so the tick sends the move. */
    synchronized void move(double x, double y, double z) {
        position = position.add(x, y, z);
        moved = true;
    }

    BlockPos feet() {
        return BlockPos.containing(position);
    }

    int nextSequence() {
        return ++sequence;
    }

    void awaitAck(int number) {
        await("the server handles action " + number, () -> acknowledged.stream().anyMatch(ack -> ack >= number));
    }

    void await(String what, BooleanSupplier condition) {
        long deadline = System.currentTimeMillis() + TIMEOUT_MILLIS;
        while (!condition.getAsBoolean()) {
            if (failure != null || System.currentTimeMillis() > deadline) {
                throw new IllegalStateException("waited for: " + what + (failure == null ? "" : ", " + failure));
            }
            sleep(5);
        }
    }

    static void sleep(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override
    public void close() throws IOException {
        socket.close();
    }
}
