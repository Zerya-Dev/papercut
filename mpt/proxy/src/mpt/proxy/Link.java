package mpt.proxy;

import com.google.gson.JsonObject;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.common.ClientboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.ClientboundDisconnectPacket;
import net.minecraft.network.protocol.game.ClientGamePacketListener;
import net.minecraft.network.protocol.game.ClientboundSystemChatPacket;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.network.protocol.login.ServerboundHelloPacket;

/** One client of the gateway and its connection to the server. */
final class Link {
    private static final int BUFFER = 1 << 16;

    private final Gateway gateway;
    private final Socket client;
    private final Socket upstream = new Socket();
    private final Session session = new Session();
    private final Object toClient = new Object();
    /** Seen since the last marker, so their tick is not known yet. */
    private final List<JsonObject> open = new ArrayList<>();
    private volatile String player;
    private volatile long sent;
    private volatile long tick = -1;
    private volatile boolean hasLeft;

    Link(Gateway gateway, Socket client) {
        this.gateway = gateway;
        this.client = client;
    }

    String player() {
        return player;
    }

    long sent() {
        return sent;
    }

    /** The server has named a tick to this client, so from now on it names every tick. */
    boolean isPlaying() {
        return tick >= 0;
    }

    /** The client is gone, but the server has not heard of it yet. */
    boolean hasLeft() {
        return hasLeft;
    }

    void release() throws IOException {
        upstream.close();
    }

    boolean isBehind(long wanted) {
        return isPlaying() && tick < wanted;
    }

    void serve(int server) {
        gateway.opened(this);
        try (client; upstream) {
            upstream.connect(new InetSocketAddress(InetAddress.getLoopbackAddress(), server));
            client.setTcpNoDelay(true);
            upstream.setTcpNoDelay(true);
            Thread back = Thread.ofPlatform().daemon().name("to-client").start(() -> pump(upstream, client, Direction.TO_CLIENT));
            pump(client, upstream, Direction.TO_SERVER);
            if (isPlaying()) {
                leave();
            } else {
                upstream.close();
            }
            back.join();
        } catch (IOException e) {
            Gateway.LOG.println("gateway: " + e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            if (isPlaying()) {
                leave();
            } else if (player != null) {
                Gateway.LOG.println("gateway: " + player + " was gone before the world was there, in the phase "
                        + session.phase(Direction.TO_CLIENT));
            }
            gateway.closed(this);
        }
    }

    private void leave() {
        if (!hasLeft) {
            hasLeft = true;
            gateway.add(event("left"));
        }
    }

    private void pump(Socket from, Socket to, Direction direction) {
        Frames frames = new Frames();
        ByteBuf raw = Unpooled.buffer();
        Object turn = direction == Direction.TO_CLIENT ? toClient : new Object();
        // What a client sent before it left stays with the server until `release`.
        try (from; Socket ends = direction == Direction.TO_CLIENT ? to : null) {
            InputStream in = from.getInputStream();
            byte[] buffer = new byte[BUFFER];
            for (int count; (count = in.read(buffer)) > 0; ) {
                raw.discardReadBytes().writeBytes(buffer, 0, count);
                frames.feed(Arrays.copyOf(buffer, count));
                synchronized (turn) {
                    write(to, direction, pass(direction, frames, raw));
                }
            }
        } catch (IOException | Frames.FramingLost e) {
            if (!client.isClosed() && !upstream.isClosed()) {
                Gateway.LOG.println("gateway: " + e);
            }
        }
    }

    private void write(Socket to, Direction direction, byte[] bytes) throws IOException {
        try {
            to.getOutputStream().write(bytes);
        } catch (IOException e) {
            if (direction == Direction.TO_SERVER || !isPlaying()) {
                throw e;
            }
        }
    }

    /** The whole packets that have arrived, without those that are meant for us. */
    private byte[] pass(Direction direction, Frames frames, ByteBuf raw) throws Frames.FramingLost {
        ByteArrayOutputStream passed = new ByteArrayOutputStream();
        while (true) {
            if (session.compressed(direction)) {
                frames.compress();
            }
            Frames.Frame frame = frames.next();
            if (frame == null) {
                return passed.toByteArray();
            }
            byte[] wire = new byte[frame.wire()];
            raw.readBytes(wire);
            if (frame.error() != null || look(direction, frame.packet())) {
                passed.writeBytes(wire);
            }
        }
    }

    private boolean look(Direction direction, byte[] bytes) {
        Session.Decoded decoded;
        synchronized (session) {
            decoded = session.decode(direction, bytes);
        }
        if (decoded.error() != null) {
            Gateway.LOG.println("gateway: cannot read " + decoded.name() + ": " + decoded.error());
        }
        if (session.encrypted()) {
            throw new IllegalStateException("the server encrypts, it must run in offline mode");
        }
        if (decoded.packet() instanceof ServerboundHelloPacket hello) {
            player = hello.name();
            Gateway.LOG.println("gateway: " + player + " is logging in");
        }
        if (!decoded.phase().equals("play")) {
            return true;
        }
        if (direction == Direction.TO_CLIENT) {
            seen(decoded);
            return true;
        }
        JsonObject deed = Deeds.of(decoded);
        boolean ours = deed != null && deed.get("kind").getAsString().equals("chat") && deed.get("text").getAsString().startsWith("!");
        // Both in one step: whoever learns about the deed also learns the count that includes it.
        synchronized (gateway) {
            if (deed != null) {
                deed.addProperty("player", player);
                deed.addProperty("sent", sent);
                gateway.add(deed);
            }
            if (!ours) {
                sent++;
            }
        }
        return !ours;
    }

    private void seen(Session.Decoded decoded) {
        if (decoded.packet() instanceof ClientboundCustomPayloadPacket && decoded.data() instanceof JsonObject data && data.has("tick")) {
            ended(data.get("tick").getAsLong());
            return;
        }
        for (JsonObject event : Sights.of(decoded.packet())) {
            event.addProperty("player", player);
            open.add(event);
        }
    }

    private void ended(long number) {
        synchronized (gateway) {
            if (!isPlaying()) {
                gateway.add(event("joined"));
            }
            for (JsonObject event : open) {
                event.addProperty("tick", number);
                gateway.add(event);
            }
            tick = number;
            gateway.ticked();
        }
        open.clear();
    }

    private JsonObject event(String kind) {
        JsonObject event = new JsonObject();
        event.addProperty("kind", kind);
        event.addProperty("player", player);
        return event;
    }

    void say(String text) {
        try {
            send(new ClientboundSystemChatPacket(Component.literal(text), false));
        } catch (IOException e) {
            // Nobody is there to read it any more, and the runner hears that as an event.
        }
    }

    void kick(String text) throws IOException {
        send(new ClientboundDisconnectPacket(Component.literal(text)));
        // The client has to read the reason before the connection ends.
        client.shutdownOutput();
        upstream.close();
    }

    private void send(Packet<? super ClientGamePacketListener> packet) throws IOException {
        ByteBuf content = Unpooled.buffer();
        boolean compressed;
        synchronized (session) {
            GameProtocols.CLIENTBOUND_TEMPLATE.bind(RegistryFriendlyByteBuf.decorator(session.registries().access()))
                    .codec().encode(content, packet);
            compressed = session.compressed(Direction.TO_CLIENT);
        }
        FriendlyByteBuf frame = new FriendlyByteBuf(Unpooled.buffer());
        frame.writeVarInt(content.readableBytes() + (compressed ? 1 : 0));
        if (compressed) {
            // An uncompressed size of 0 means that this packet is not compressed.
            frame.writeByte(0);
        }
        frame.writeBytes(content);
        synchronized (toClient) {
            client.getOutputStream().write(frame.array(), 0, frame.readableBytes());
        }
    }
}
