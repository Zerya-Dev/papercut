package mpt.driver;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import mpt.driver.mixin.ServerConnectionListenerAccessor;
import net.minecraft.SharedConstants;
import net.minecraft.network.Connection;
import net.minecraft.network.protocol.common.ClientboundCustomPayloadPacket;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import net.minecraft.world.level.storage.LevelResource;
import net.minecraft.world.phys.Vec3;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Runs on the server thread and lets a tick pass only inside a `step`. See mpt/docs/protocol.md. */
public final class Driver {
    public static final String READY_VARIABLE = "MPT_READY";
    public static final Vec3 JOINING_POSITION = new Vec3(0.5, 66, 0.5);

    private static final Logger LOGGER = LoggerFactory.getLogger("mpt-driver");
    private static final int PROTOCOL = 1;
    private static final long TIMEOUT_NANOS = TimeUnit.SECONDS.toNanos(10);
    private static final long LOGIN_PAUSE_NANOS = TimeUnit.MILLISECONDS.toNanos(1);

    private static Driver instance;
    private static volatile long seed;

    private final MinecraftServer server;
    private final World world;
    private final Channel channel = new Channel();

    private long tick;
    private int ticksLeft;
    private JsonElement stepId;

    public static Driver of(MinecraftServer server) {
        if (instance == null) {
            try {
                instance = new Driver(server);
            } catch (IOException e) {
                throw new IllegalStateException("cannot start the MPT driver", e);
            }
        }
        return instance;
    }

    public static long seed() {
        return seed;
    }

    /** Whether the server thread is in a tick of a `step`. */
    static boolean isStepping() {
        return instance != null && instance.ticksLeft > 0 && Thread.currentThread() == serverThread();
    }

    public static Thread serverThread() {
        return instance == null ? null : instance.server.getRunningThread();
    }

    private Driver(MinecraftServer server) throws IOException {
        this.server = server;
        this.world = new World(server);
        if (World.RESTARTED) {
            seed = server.getWorldGenSettings().options().seed();
        }
        Path ready = Path.of(System.getenv(READY_VARIABLE)).toAbsolutePath();
        Path partial = ready.resolveSibling(ready.getFileName() + ".partial");
        Files.writeString(partial, new Gson().toJson(Map.of(
            "game", gamePort(),
            "driver", channel.port(),
            "datapacks", server.getWorldPath(LevelResource.DATAPACK_DIR).toAbsolutePath().normalize().toString())));
        Files.move(partial, ready, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    private int gamePort() {
        var listener = (ServerConnectionListenerAccessor) server.getConnection();
        return ((InetSocketAddress) listener.mpt$channels().getFirst().channel().localAddress()).getPort();
    }

    public void tick(Runnable vanillaTick) {
        while (ticksLeft == 0) {
            if (!server.isRunning()) {
                return;
            }
            handleNextRequest();
        }
        if (someoneIsLoggingIn()) {
            LockSupport.parkNanos(LOGIN_PAUSE_NANOS);
        }
        world.settle();
        waitingTasks();
        vanillaTick.run();
        world.settle();
        tick++;
        ticksLeft--;
        sendMarkers();
        if (ticksLeft == 0) {
            channel.result(stepId, Map.of("tick", tick));
        }
    }

    private void waitingTasks() {
        ((ServerInternals) server).mpt$runWaitingTasks();
    }

    private void handleNextRequest() {
        Channel.Request request;
        try {
            request = channel.poll(200);
        } catch (InterruptedException e) {
            return;
        }
        if (request == null) {
            return;
        }
        try {
            Object result = handle(request);
            if (result != null) {
                channel.result(request.id(), result);
            }
        } catch (RequestError e) {
            channel.error(request.id(), e.code, e.getMessage());
        } catch (RuntimeException e) {
            LOGGER.error("MPT request {} failed", request.method(), e);
            channel.error(request.id(), "internal", e.toString());
        }
    }

    /** A step answers later, when its last tick has ended. */
    private Object handle(Channel.Request request) throws RequestError {
        JsonObject params = request.params();
        return switch (request.method()) {
            case "hello" -> hello(params);
            case "reset" -> {
                seed = parseSeed(params);
                tick = 0;
                world.reset();
                if (params.has("dimensions") && params.get("dimensions").getAsBoolean()) {
                    world.keepUnloaded();
                }
                sendMarkers();
                yield Map.of();
            }
            case "scene" -> {
                world.place(params);
                yield Map.of();
            }
            case "step" -> {
                startStep(request.id(), params);
                yield null;
            }
            case "spawn" -> {
                world.spawn(params);
                yield Map.of();
            }
            case "give" -> {
                world.give(params);
                yield Map.of();
            }
            case "connect" -> {
                connect();
                yield Map.of();
            }
            case "stop" -> {
                world.keepSeed(seed);
                server.halt(false);
                yield Map.of();
            }
            case "entities" -> world.entities(params);
            case "block" -> world.block(params);
            case "spawn_in_chunk" -> world.spawnInChunk(params);
            case "world_random" -> world.random(params);
            case "set_rights" -> {
                world.rights(params);
                yield Map.of();
            }
            case "vanilla:blocks" -> world.blocks(params);
            default -> throw RequestError.unsupported("unknown method " + request.method());
        };
    }

    /** The part of a tick that logs players in. Everyone who is already in the world stays untouched. */
    private void connect() {
        var listener = (ServerConnectionListenerAccessor) server.getConnection();
        var connections = server.getConnection().getConnections();
        LockSupport.parkNanos(LOGIN_PAUSE_NANOS);
        waitingTasks();
        server.packetProcessor().processQueuedPackets();
        synchronized (connections) {
            listener.mpt$addPendingConnections();
            connections.stream()
                .filter(c -> c.isConnected() && !(c.getPacketListener() instanceof ServerGamePacketListenerImpl))
                .forEach(Connection::tick);
        }
        world.settle();
        server.getPlayerList().getPlayers().forEach(player -> player.connection.chunkSender.sendNextChunks(player));
    }

    private static Object hello(JsonObject params) throws RequestError {
        if (!params.has("protocol") || params.get("protocol").getAsInt() != PROTOCOL) {
            throw RequestError.invalid("this driver uses protocol version " + PROTOCOL);
        }
        String version = SharedConstants.getCurrentVersion().name();
        return Map.of(
            "protocol", PROTOCOL,
            "engine", "vanilla",
            "engineVersion", version,
            "minecraft", version,
            "capabilities", List.of("exact-step", "seeded-mobs", "entities", "spawn-in-chunk", "world-random", "rights", "saves-world", "dimensions"),
            "extensions", List.of("vanilla:blocks"));
    }

    static long parseSeed(JsonObject params) throws RequestError {
        try {
            return Long.parseLong(params.get("seed").getAsString());
        } catch (RuntimeException e) {
            throw RequestError.invalid("seed must be a signed 64-bit integer in decimal");
        }
    }

    private void startStep(JsonElement id, JsonObject params) throws RequestError {
        int ticks = params.has("ticks") ? params.get("ticks").getAsInt() : 0;
        if (ticks < 1) {
            throw RequestError.invalid("ticks must be at least 1");
        }
        Map<String, Long> received = new HashMap<>();
        if (params.has("received")) {
            params.getAsJsonObject("received").entrySet().forEach(e -> received.put(e.getKey(), e.getValue().getAsLong()));
        }
        List<ServerPlayer> named =
            server.getPlayerList().getPlayers().stream().filter(p -> received.containsKey(name(p))).toList();
        long deadline = System.nanoTime() + TIMEOUT_NANOS;
        for (ServerPlayer player : named) {
            Gate gate = Gate.of(player);
            long wanted = received.get(name(player));
            while (gate.mpt$received() < wanted && gate.mpt$isOpen()) {
                if (System.nanoTime() > deadline) {
                    throw new RequestError("timeout", "got %d of %d packets from %s"
                        .formatted(gate.mpt$received(), wanted, name(player)));
                }
                LockSupport.parkNanos(this, 1_000_000);
            }
        }
        named.forEach(player -> Gate.of(player).mpt$release(received.get(name(player))));
        stepId = id;
        ticksLeft = ticks;
    }

    private static String name(ServerPlayer player) {
        return player.getGameProfile().name();
    }

    private boolean someoneIsLoggingIn() {
        var connections = server.getConnection().getConnections();
        synchronized (connections) {
            return connections.stream().anyMatch(c -> !(c.getPacketListener() instanceof ServerGamePacketListenerImpl));
        }
    }

    private void sendMarkers() {
        List<ServerPlayer> players = server.getPlayerList().getPlayers();
        var packet = new ClientboundCustomPayloadPacket(new TickMarker(tick));
        if (ticksLeft > 0) {
            players.forEach(player -> player.connection.send(packet));
            return;
        }
        var sent = new CountDownLatch(players.size());
        players.forEach(player -> player.connection.send(packet, future -> sent.countDown()));
        try {
            sent.await(TIMEOUT_NANOS, TimeUnit.NANOSECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
