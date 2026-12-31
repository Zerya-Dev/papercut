package mpt.player;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.mojang.brigadier.StringReader;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import io.netty.buffer.Unpooled;
import io.netty.channel.Channel;
import io.netty.channel.ChannelFuture;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.socket.DuplexChannel;
import java.util.stream.Collectors;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.time.Instant;
import java.util.ArrayList;
import java.util.BitSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import net.minecraft.commands.arguments.item.ItemParser;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.PositionAndRotation;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.SectionPos;
import net.minecraft.core.UUIDUtil;
import net.minecraft.network.Connection;
import net.minecraft.network.ConnectionProtocol;
import net.minecraft.network.DisconnectionDetails;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.HandlerNames;
import net.minecraft.network.PacketListener;
import net.minecraft.network.QueryProperties;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.ServerConnectionDetails;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.LastSeenMessages;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.PacketFlow;
import net.minecraft.network.protocol.common.ClientboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.ClientboundDisconnectPacket;
import net.minecraft.network.protocol.common.ClientboundKeepAlivePacket;
import net.minecraft.network.protocol.common.ClientboundPingPacket;
import net.minecraft.network.protocol.common.ClientboundResourcePackPushPacket;
import net.minecraft.network.protocol.common.ClientboundUpdateTagsPacket;
import net.minecraft.network.protocol.common.ServerboundClientInformationPacket;
import net.minecraft.network.protocol.common.ServerboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.ServerboundKeepAlivePacket;
import net.minecraft.network.protocol.common.ServerboundPongPacket;
import net.minecraft.network.protocol.common.ServerboundResourcePackPacket;
import net.minecraft.network.protocol.common.custom.BrandPayload;
import net.minecraft.network.protocol.configuration.ClientConfigurationPacketListener;
import net.minecraft.network.protocol.configuration.ClientboundCodeOfConductPacket;
import net.minecraft.network.protocol.configuration.ClientboundFinishConfigurationPacket;
import net.minecraft.network.protocol.configuration.ClientboundRegistryDataPacket;
import net.minecraft.network.protocol.configuration.ClientboundSelectKnownPacks;
import net.minecraft.network.protocol.configuration.ConfigurationProtocols;
import net.minecraft.network.protocol.configuration.ServerboundAcceptCodeOfConductPacket;
import net.minecraft.network.protocol.configuration.ServerboundFinishConfigurationPacket;
import net.minecraft.network.protocol.configuration.ServerboundSelectKnownPacks;
import net.minecraft.network.protocol.cookie.ClientboundCookieRequestPacket;
import net.minecraft.network.protocol.cookie.ServerboundCookieResponsePacket;
import net.minecraft.network.protocol.game.ClientGamePacketListener;
import net.minecraft.network.protocol.game.ClientboundBlockChangedAckPacket;
import net.minecraft.network.protocol.game.ClientboundBlockUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundBundlePacket;
import net.minecraft.network.protocol.game.ClientboundChunkBatchFinishedPacket;
import net.minecraft.network.protocol.game.ClientboundChunkBatchStartPacket;
import net.minecraft.network.protocol.game.ClientboundDisguisedChatPacket;
import net.minecraft.network.protocol.game.ClientboundForgetLevelChunkPacket;
import net.minecraft.network.protocol.game.ClientboundLevelChunkWithLightPacket;
import net.minecraft.network.protocol.game.ClientboundLightUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundLoginPacket;
import net.minecraft.network.protocol.game.ClientboundPlayerChatPacket;
import net.minecraft.network.protocol.game.ClientboundPlayerPositionPacket;
import net.minecraft.network.protocol.game.ClientboundRespawnPacket;
import net.minecraft.network.protocol.game.ClientboundSectionBlocksUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundSetChunkCacheCenterPacket;
import net.minecraft.network.protocol.game.ClientboundStartConfigurationPacket;
import net.minecraft.network.protocol.game.ClientboundSystemChatPacket;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.network.protocol.game.ServerboundAcceptTeleportationPacket;
import net.minecraft.network.protocol.game.ServerboundAttackPacket;
import net.minecraft.network.protocol.game.ServerboundChatCommandPacket;
import net.minecraft.network.protocol.game.ServerboundChangeGameModePacket;
import net.minecraft.network.protocol.game.ServerboundChatPacket;
import net.minecraft.network.protocol.game.ServerboundChunkBatchReceivedPacket;
import net.minecraft.network.protocol.game.ServerboundClientCommandPacket;
import net.minecraft.network.protocol.game.ServerboundClientTickEndPacket;
import net.minecraft.network.protocol.game.ServerboundConfigurationAcknowledgedPacket;
import net.minecraft.network.protocol.game.ServerboundInteractPacket;
import net.minecraft.network.protocol.game.ServerboundMovePlayerPacket;
import net.minecraft.network.protocol.game.ServerboundPickItemFromBlockPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerActionPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerAbilitiesPacket;
import net.minecraft.network.protocol.game.ServerboundPaddleBoatPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerCommandPacket;
import net.minecraft.network.protocol.game.ServerboundMoveVehiclePacket;
import net.minecraft.network.protocol.game.ServerboundPlayerInputPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerLoadedPacket;
import net.minecraft.network.protocol.game.ServerboundPunchPacket;
import net.minecraft.network.protocol.game.ServerboundRenameItemPacket;
import net.minecraft.network.protocol.game.ServerboundSetCarriedItemPacket;
import net.minecraft.network.protocol.game.ServerboundSetCreativeModeSlotPacket;
import net.minecraft.network.protocol.game.ServerboundSignUpdatePacket;
import net.minecraft.network.protocol.game.ServerboundUseItemOnPacket;
import net.minecraft.network.protocol.game.ServerboundUseItemPacket;
import net.minecraft.network.protocol.login.ClientLoginPacketListener;
import net.minecraft.network.protocol.login.ClientboundCustomQueryPacket;
import net.minecraft.network.protocol.login.ClientboundKeyPacket;
import net.minecraft.network.protocol.login.ClientboundLoginDisconnectPacket;
import net.minecraft.network.protocol.login.ClientboundLoginFinishedPacket;
import net.minecraft.network.protocol.login.ClientboundSetupCompressionPacket;
import net.minecraft.network.protocol.login.ConnectionOptionsPacket;
import net.minecraft.network.protocol.login.ServerboundCustomQueryAnswerPacket;
import net.minecraft.network.protocol.login.ServerboundHelloPacket;
import net.minecraft.network.protocol.login.ServerboundLoginAcknowledgedPacket;
import net.minecraft.server.level.ChunkTrackingView;
import net.minecraft.server.level.ClientInformation;
import net.minecraft.server.network.EventLoopGroupHolder;
import net.minecraft.server.packs.repository.KnownPack;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.PositionMoveRotation;
import net.minecraft.world.entity.player.Abilities;
import net.minecraft.world.entity.player.Input;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.entity.SignTextSlot;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.dimension.DimensionType;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;

/** One player. After the connection is made, everything here runs on its network thread. */
final class TestPlayer {
    record Acted(long sent, long at) {
        Acted(long sent) {
            this(sent, Watch.now());
        }
    }

    private static final int HOTBAR_START = 36;
    private static final int LOADED_RADIUS = 2;
    /** What the game itself claims before its settings are known. */
    static final int DEFAULT_VIEW = ClientInformation.createDefault().viewDistance();

    private static final float CHUNKS_PER_TICK = 64;
    private static final int LEAVE_TIMEOUT_MILLIS = 1000;

    private final String name;
    /** In chunks, as in the settings of a client. */
    private final int view;
    private final Connection connection = new Connection(PacketFlow.CLIENTBOUND) {
        @Override
        public void exceptionCaught(ChannelHandlerContext context, Throwable cause) {
            if (failure == null) {
                failure = causes(cause);
            }
            super.exceptionCaught(context, cause);
        }
    };
    private final CompletableFuture<Acted> joined = new CompletableFuture<>();
    private final Observations observations = new Observations(() -> this.sent);
    private final Faults faults = new Faults();
    private final Clicks clicks = new Clicks(observations::probe, faults);
    private final Welcome welcome = new Welcome();
    private final GameProtocols.Context context = new GameProtocols.Context() {
        @Override
        public boolean hasInfiniteMaterials() {
            return true;
        }

        @Override
        public boolean canUseCommandBlocks() {
            return true;
        }
    };

    private volatile Channel channel;
    private volatile boolean lost;
    private String disconnectReason;
    /** What went wrong in this player, for example a packet that it could not read. */
    private String failure;
    private int compressionThreshold;
    private Registries received = new Registries();
    private RegistryAccess registries;
    private Chunks chunks;
    private Probes probes;
    private boolean sneaking;
    private Set<String> keys = Set.of();
    private boolean sprinting;
    private int entityId;
    private int serverView;
    private PositionMoveRotation position;
    /** Where the player looked and how they moved before a respawn that keeps it: a relative teleport builds on it. */
    private PositionMoveRotation carried;
    private String dimension;
    private String changedDimension;
    private boolean beenElsewhere;
    private final PacketLog packets = new PacketLog();
    private boolean loaded;
    private boolean insideBatch;
    private Watch watch;
    private long sent;

    TestPlayer(String name, int view) {
        this.name = name;
        this.view = view;
    }

    // ---- requests

    CompletableFuture<Acted> join(int port) {
        var address = new InetSocketAddress(InetAddress.getLoopbackAddress(), port);
        ChannelFuture connecting = Connection.connect(address, EventLoopGroupHolder.remote(true), connection);
        channel = connecting.channel();
        connecting.addListener(done -> {
            if (!done.isSuccess()) {
                joined.completeExceptionally(RequestError.invalid("cannot connect to port " + port + ": " + done.cause()));
                return;
            }
            // Mojang's Connection learns about its channel only after this callback.
            channel.eventLoop().execute(() -> logIn(port));
        });
        return joined;
    }

    private void logIn(int port) {
        channel.pipeline().remove("timeout");
        channel.closeFuture().addListener(closed -> connectionLost());
        connection.initiateServerboundPlayConnection(
            new ServerConnectionDetails("127.0.0.1", port, QueryProperties.EMPTY),
            listener(ClientLoginPacketListener.class, ConnectionProtocol.LOGIN));
        // The server has to work out the id by itself, so this is a wrong one.
        connection.send(new ServerboundHelloPacket(name, UUIDUtil.createOfflinePlayerUUID("not " + name)));
    }

    /** Waits for the server to close its side, so that the next tick surely sees the player gone. */
    CompletableFuture<Void> leave() {
        var left = new CompletableFuture<Void>();
        if (channel == null || !channel.isOpen()) {
            left.complete(null);
            return left;
        }
        channel.closeFuture().addListener(closed -> left.complete(null));
        ((DuplexChannel) channel).shutdownOutput();
        channel.eventLoop().schedule(() -> channel.close(), LEAVE_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS);
        return left;
    }

    boolean isLost() {
        return lost;
    }

    CompletableFuture<Acted> act(JsonObject action) {
        return onNetworkThread(answer -> {
            if (!joined.isDone() || lost) {
                throw RequestError.invalid(name + " is not in the game");
            }
            long at = Watch.now();
            perform(action);
            play(ServerboundClientTickEndPacket.INSTANCE);
            answer.complete(new Acted(sent, at));
        });
    }

    CompletableFuture<Observations.Observed> observe(long tick) {
        return onNetworkThread(answer -> {
            // A new scene, but not every server lets the player join again for it.
            if (tick == 0) {
                sneaking = false;
                sprinting = false;
                keys = Set.of();
            }
            observations.observe(tick, answer);
        });
    }

    /** From now on nothing is kept for `observe`. Without positions that ends. */
    CompletableFuture<Acted> watch(Set<BlockPos> positions) {
        return onNetworkThread(answer -> {
            watch = positions.isEmpty() ? null : new Watch(positions);
            answer.complete(new Acted(sent));
        });
    }

    CompletableFuture<Watch.Seen> watched() {
        return onNetworkThread(answer -> {
            if (lost || watch == null) {
                throw RequestError.invalid(name + (lost ? " lost the connection: " + disconnectReason : " watches nothing"));
            }
            answer.complete(watch.take());
        });
    }

    /** Types a line into the chat, without a signature as a client does on a server in offline mode. */
    CompletableFuture<Acted> chat(String text) {
        return onNetworkThread(answer -> {
            say(text);
            answer.complete(new Acted(sent));
        });
    }

    CompletableFuture<Map<String, Object>> blocks() {
        return onNetworkThread(answer -> answer.complete(Map.of("blocks", chunks.solid())));
    }

    CompletableFuture<Map<String, Object>> inventory() {
        return onNetworkThread(answer -> answer.complete(probes.inventory.describe()));
    }

    CompletableFuture<Welcome> welcome() {
        return onNetworkThread(answer -> answer.complete(welcome));
    }

    /** What the server sent and did not take back, and what was wrong with it. */
    CompletableFuture<Chunks.Received> received() {
        return onNetworkThread(answer -> answer.complete(chunks.describe()));
    }

    /** All blocks of a chunk, also the air. */
    CompletableFuture<Chunks.Column> column(int x, int z) {
        return onNetworkThread(answer -> answer.complete(chunks.column(x, z)));
    }

    /** Sends packets as they are, each with its id, so that they may be broken. */
    CompletableFuture<Acted> send(List<byte[]> packets) {
        return onNetworkThread(answer -> {
            ChannelHandlerContext behindEncoder = channel.pipeline().context(HandlerNames.ENCODER);
            for (byte[] packet : packets) {
                sent++;
                behindEncoder.write(Unpooled.wrappedBuffer(packet));
            }
            behindEncoder.flush();
            answer.complete(new Acted(sent));
        });
    }

    private interface Task<T> {
        void run(CompletableFuture<T> answer) throws RequestError;
    }

    private <T> CompletableFuture<T> onNetworkThread(Task<T> task) {
        var answer = new CompletableFuture<T>();
        channel.eventLoop().execute(() -> {
            try {
                task.run(answer);
            } catch (RequestError | RuntimeException e) {
                answer.completeExceptionally(e);
            }
        });
        return answer;
    }

    // ---- actions

    private void perform(JsonObject action) throws RequestError {
        String kind = action.get("kind").getAsString();
        switch (kind) {
            case "move" -> move(action);
            case "drive" -> drive(action);
            case "paddle" -> play(new ServerboundPaddleBoatPacket(action.get("left").getAsBoolean(), action.get("right").getAsBoolean()));
            case "keys" -> {
                keys = action.getAsJsonArray("held").asList().stream().map(JsonElement::getAsString).collect(Collectors.toSet());
                sendInput();
            }
            case "use" -> use(blockPos(action), face(action.get("face").getAsString()), action.getAsJsonArray("at"));
            case "attack" -> {
                play(new ServerboundAttackPacket(entity(action)));
                play(ServerboundPunchPacket.INSTANCE);
            }
            case "interact" -> play(new ServerboundInteractPacket(entity(action), InteractionHand.MAIN_HAND, Vec3.ZERO, sneaking));
            case "click" -> play(probes.inventory.click(action.get("window").getAsString(), action.get("slot").getAsString(),
                action.get("button").getAsInt(), action.get("input").getAsString()));
            case "press" -> play(probes.inventory.press(action.get("window").getAsString(), action.get("button").getAsInt()));
            case "choose" -> play(probes.inventory.choose(action.get("window").getAsString(), action.get("slot").getAsString(), action.get("index").getAsInt()));
            case "shut" -> play(probes.inventory.shut(action.get("window").getAsString(), action.get("slot").getAsInt(), action.get("shut").getAsBoolean()));
            case "rename" -> play(new ServerboundRenameItemPacket(action.get("name").getAsString()));
            case "recipe" -> play(probes.recipes.place(probes.inventory.idOf(action.get("window").getAsString()), action.get("item").getAsString(),
                action.get("all").getAsBoolean()));
            case "close" -> play(probes.inventory.close(action.get("window").getAsString()));
            case "drop" -> play(new ServerboundPlayerActionPacket(action.get("all").getAsBoolean()
                ? ServerboundPlayerActionPacket.Action.DROP_ALL_ITEMS
                : ServerboundPlayerActionPacket.Action.DROP_ITEM, BlockPos.ZERO, Direction.DOWN));
            case "swing" -> play(ServerboundPunchPacket.INSTANCE);
            case "sneak" -> {
                sneaking = action.get("on").getAsBoolean();
                sendInput();
            }
            case "fly" -> {
                var abilities = new Abilities();
                abilities.flying = action.get("on").getAsBoolean();
                play(new ServerboundPlayerAbilitiesPacket(abilities));
            }
            case "switch-mode" -> play(new ServerboundChangeGameModePacket(GameType.byName(action.get("mode").getAsString())));
            case "advancement-tab" -> play(probes.advancementTab(action.get("tab").getAsString()));
            case "sprint" -> sprint(action.get("on").getAsBoolean());
            case "break" -> destroy(blockPos(action), phase(action));
            case "say" -> say(action.get("text").getAsString());
            case "pick" -> play(new ServerboundPickItemFromBlockPacket(blockPos(action), false));
            case "write" -> play(new ServerboundSignUpdatePacket(blockPos(action),
                action.getAsJsonArray("lines").asList().stream().map(JsonElement::getAsString).toList(),
                action.has("back") ? SignTextSlot.BACK : SignTextSlot.FRONT));
            case "respawn" -> play(new ServerboundClientCommandPacket(ServerboundClientCommandPacket.Action.PERFORM_RESPAWN));
            case "hold" -> hold(action.get("item").getAsString(), action.get("count").getAsInt(),
                action.has("slot") ? action.get("slot").getAsInt() : 0);
            case "select" -> {
                probes.inventory.select(action.get("slot").getAsInt());
                play(new ServerboundSetCarriedItemPacket(probes.inventory.selected()));
            }
            case "use-ahead" -> useAhead(action.get("reach").getAsDouble());
            case "use-offhand" -> useItem(InteractionHand.OFF_HAND);
            case "release" -> play(new ServerboundPlayerActionPacket(
                ServerboundPlayerActionPacket.Action.RELEASE_USE_ITEM, BlockPos.ZERO, Direction.DOWN));
            case "command" -> {
                String text = action.get("text").getAsString();
                play(new ServerboundChatCommandPacket(text.startsWith("/") ? text.substring(1) : text));
            }
            default -> throw new RequestError("unsupported", "unknown action " + kind);
        }
    }

    private void move(JsonObject action) {
        JsonArray to = action.getAsJsonArray("to");
        var target = new Vec3(to.get(0).getAsDouble(), to.get(1).getAsDouble(), to.get(2).getAsDouble());
        float yaw = action.has("yaw") ? action.get("yaw").getAsFloat() : position.yRot();
        float pitch = action.has("pitch") ? action.get("pitch").getAsFloat() : position.xRot();
        probes.moving(position.position(), target);
        position = new PositionMoveRotation(target, Vec3.ZERO, yaw, pitch);
        boolean ground = action.has("ground") && action.get("ground").getAsBoolean();
        play(new ServerboundMovePlayerPacket.PosRot(target, yaw, pitch, ground, false));
    }

    /** What a client says each tick about the vehicle that it steers itself. */
    private void drive(JsonObject action) {
        JsonArray to = action.getAsJsonArray("to");
        var target = new Vec3(to.get(0).getAsDouble(), to.get(1).getAsDouble(), to.get(2).getAsDouble());
        float yaw = action.has("yaw") ? action.get("yaw").getAsFloat() : position.yRot();
        float pitch = action.has("pitch") ? action.get("pitch").getAsFloat() : position.xRot();
        boolean ground = action.has("ground") && action.get("ground").getAsBoolean();
        play(new ServerboundMoveVehiclePacket(PositionAndRotation.of(target, yaw, pitch), ground));
    }

    private void say(String text) {
        var nothingSeen = new LastSeenMessages.Update(0, new BitSet(), (byte) 0);
        play(new ServerboundChatPacket(text, Instant.now(), 0, Optional.empty(), nothingSeen));
    }

    private void use(BlockPos pos, Direction face, JsonArray at) {
        if (watch != null) {
            watch.follow(pos, chunks.get(pos));
            watch.follow(pos.relative(face), chunks.get(pos.relative(face)));
        }
        Vec3 hit = at == null
            ? Vec3.atCenterOf(pos).relative(face, 0.5)
            : Vec3.atLowerCornerOf(pos).add(at.get(0).getAsDouble(), at.get(1).getAsDouble(), at.get(2).getAsDouble());
        play(new ServerboundUseItemOnPacket(
            InteractionHand.MAIN_HAND, new BlockHitResult(hit, face, pos, false), clicks.next("use", pos, pos.relative(face))));
    }

    private void destroy(BlockPos pos, ServerboundPlayerActionPacket.Action phase) {
        if (watch != null) {
            watch.follow(pos, chunks.get(pos));
        }
        play(new ServerboundPlayerActionPacket(phase, pos, Direction.UP, clicks.next("break", pos)));
    }

    private static ServerboundPlayerActionPacket.Action phase(JsonObject action) throws RequestError {
        String phase = action.has("phase") ? action.get("phase").getAsString() : "start";
        return switch (phase) {
            case "start" -> ServerboundPlayerActionPacket.Action.START_DESTROY_BLOCK;
            case "stop" -> ServerboundPlayerActionPacket.Action.STOP_DESTROY_BLOCK;
            case "give-up" -> ServerboundPlayerActionPacket.Action.ABORT_DESTROY_BLOCK;
            default -> throw RequestError.invalid("unknown phase " + phase);
        };
    }

    /** One right click at whatever the player looks at, or into the air. */
    private void useAhead(double reach) {
        BlockHitResult target = Aim.at(chunks, position, reach);
        if (target.getType() == HitResult.Type.MISS || probes.inventory.heldItemAimsItself()) {
            useItem(InteractionHand.MAIN_HAND);
        } else {
            BlockPos pos = target.getBlockPos();
            play(new ServerboundUseItemOnPacket(
                InteractionHand.MAIN_HAND, target, clicks.next("use", pos, pos.relative(target.getDirection()))));
        }
    }

    private void useItem(InteractionHand hand) {
        play(new ServerboundUseItemPacket(hand, clicks.next("use-item"), position.yRot(), position.xRot()));
    }

    private void hold(String item, int count, int slot) throws RequestError {
        ItemStack stack;
        try {
            var reader = new StringReader(item);
            stack = new ItemParser(registries).parse(reader).createItemStack(count);
            if (reader.canRead()) {
                throw RequestError.invalid("cannot read the item " + item);
            }
        } catch (CommandSyntaxException e) {
            throw RequestError.invalid(item + ": " + e.getMessage());
        }
        probes.inventory.carry("hotbar." + slot, stack);
        play(new ServerboundSetCreativeModeSlotPacket(HOTBAR_START + slot, stack));
        play(new ServerboundSetCarriedItemPacket(slot));
        probes.inventory.select(slot);
    }

    private int entity(JsonObject action) throws RequestError {
        String wanted = action.get("entity").getAsString();
        Integer id = probes.entities.idOf(wanted);
        if (id == null) {
            throw RequestError.invalid(name + " does not see " + wanted);
        }
        return id;
    }

    private void sendInput() {
        play(new ServerboundPlayerInputPacket(new Input(keys.contains("forward"), keys.contains("backward"), keys.contains("left"), keys.contains("right"),
            keys.contains("jump"), sneaking, sprinting)));
    }

    private void sprint(boolean on) {
        sprinting = on;
        sendInput();
        // The packet has no constructor without a real entity.
        var fields = new FriendlyByteBuf(Unpooled.buffer());
        fields.writeVarInt(entityId);
        fields.writeEnum(on ? ServerboundPlayerCommandPacket.Action.START_SPRINTING : ServerboundPlayerCommandPacket.Action.STOP_SPRINTING);
        fields.writeVarInt(0);
        play(ServerboundPlayerCommandPacket.STREAM_CODEC.decode(fields));
    }

    private static BlockPos blockPos(JsonObject action) {
        JsonArray pos = action.getAsJsonArray("pos");
        return new BlockPos(pos.get(0).getAsInt(), pos.get(1).getAsInt(), pos.get(2).getAsInt());
    }

    private static Direction face(String face) throws RequestError {
        Direction direction = Direction.byName(face);
        if (direction == null) {
            throw RequestError.invalid("unknown face " + face);
        }
        return direction;
    }

    private void play(Packet<?> packet) {
        sent++;
        connection.send(packet);
    }

    // ---- packets

    private <T extends PacketListener> T listener(Class<T> type, ConnectionProtocol protocol) {
        return Listener.of(type, protocol, connection, "test player " + name, packet -> handle(protocol, packet));
    }

    private void handle(ConnectionProtocol protocol, Packet<?> packet) throws RequestError {
        switch (protocol) {
            case LOGIN -> handleLogin(packet);
            case CONFIGURATION -> handleConfiguration(packet);
            default -> handlePlay(packet);
        }
    }

    private void handleLogin(Packet<?> packet) {
        switch (packet) {
            case ClientboundKeyPacket p -> disconnect("the server requires authentication, it must run in offline mode");
            case ClientboundLoginDisconnectPacket p -> disconnectReason = p.reason().getString();
            case ClientboundSetupCompressionPacket p -> compressionThreshold = p.compressionThreshold();
            case ClientboundCustomQueryPacket p ->
                connection.send(new ServerboundCustomQueryAnswerPacket(p.transactionId(), null));
            case ClientboundCookieRequestPacket p -> connection.send(new ServerboundCookieResponsePacket(p.key(), null));
            case ClientboundLoginFinishedPacket p -> {
                // The packet before only named the threshold. The server compresses from here on, the client from its answer.
                boolean compresses = ConnectionOptionsPacket.isCompression(p.options());
                if (compresses) {
                    connection.setupInboundCompression(compressionThreshold, true);
                    welcome.compression = compressionThreshold;
                }
                welcome.uuid = p.gameProfile().id().toString();
                connection.setupInboundProtocol(
                    ConfigurationProtocols.CLIENTBOUND,
                    listener(ClientConfigurationPacketListener.class, ConnectionProtocol.CONFIGURATION));
                connection.send(ServerboundLoginAcknowledgedPacket.INSTANCE);
                if (compresses) {
                    connection.setupOutboundCompression(compressionThreshold);
                }
                connection.setupOutboundProtocol(ConfigurationProtocols.SERVERBOUND);
                connection.send(new ServerboundCustomPayloadPacket(new BrandPayload("vanilla")));
                connection.send(new ServerboundClientInformationPacket(information()));
            }
            default -> {}
        }
    }

    private ClientInformation information() {
        ClientInformation usual = ClientInformation.createDefault();
        return new ClientInformation(
            usual.language(), view, usual.chatVisibility(), usual.chatColors(), usual.modelCustomisation(), usual.mainHand(),
            usual.textFilteringEnabled(), usual.allowsListing(), usual.particleStatus());
    }

    private void handleConfiguration(Packet<?> packet) {
        switch (packet) {
            case ClientboundSelectKnownPacks p -> {
                welcome.knownPacks = p.knownPacks().stream().map(KnownPack::toString).toList();
                connection.send(new ServerboundSelectKnownPacks(Registries.known(p.knownPacks())));
            }
            case ClientboundRegistryDataPacket p -> received.add(p.registry(), p.entries());
            case ClientboundUpdateTagsPacket p -> received.setTags(p.tags());
            case ClientboundCodeOfConductPacket p -> connection.send(ServerboundAcceptCodeOfConductPacket.INSTANCE);
            case ClientboundFinishConfigurationPacket p -> startPlaying();
            default -> handleCommon(packet, false);
        }
    }

    private void startPlaying() {
        registries = received.build();
        welcome.registries = received.describe(registries);
        received = new Registries();
        // Pumpkin tells about other players before it sends the login packet.
        probes = new Probes(observations::probe, faults, registries);
        var decorator = RegistryFriendlyByteBuf.decorator(registries);
        connection.setupInboundProtocol(
            Tick.readableIn(GameProtocols.CLIENTBOUND_TEMPLATE.bind(decorator)),
            listener(ClientGamePacketListener.class, ConnectionProtocol.PLAY));
        connection.send(ServerboundFinishConfigurationPacket.INSTANCE);
        connection.setupOutboundProtocol(GameProtocols.SERVERBOUND_TEMPLATE.bind(decorator, context));
    }

    private void handleCommon(Packet<?> packet, boolean playing) {
        Packet<?> answer = switch (packet) {
            case ClientboundKeepAlivePacket p -> new ServerboundKeepAlivePacket(p.getId());
            case ClientboundPingPacket p -> new ServerboundPongPacket(p.getId());
            case ClientboundCookieRequestPacket p -> new ServerboundCookieResponsePacket(p.key(), null);
            case ClientboundResourcePackPushPacket p ->
                new ServerboundResourcePackPacket(p.id(), ServerboundResourcePackPacket.Action.DECLINED);
            case ClientboundDisconnectPacket p -> {
                disconnectReason = p.reason().getString();
                yield null;
            }
            default -> null;
        };
        if (answer != null && playing) {
            play(answer);
        } else if (answer != null) {
            connection.send(answer);
        }
    }

    private static boolean needsWorld(Packet<?> packet) {
        return packet instanceof ClientboundRespawnPacket || packet instanceof ClientboundPlayerPositionPacket
            || packet instanceof ClientboundLevelChunkWithLightPacket || packet instanceof ClientboundForgetLevelChunkPacket
            || packet instanceof ClientboundLightUpdatePacket
            || packet instanceof ClientboundBlockUpdatePacket || packet instanceof ClientboundSectionBlocksUpdatePacket;
    }

    private void handlePlay(Packet<?> packet) {
        packets.add(packet);
        if (chunks == null && needsWorld(packet)) {
            disconnect("the server sent " + packet.type().id() + " before the login packet");
            return;
        }
        switch (packet) {
            case ClientboundBundlePacket bundle -> bundle.subPackets().forEach(this::handlePlay);
            case ClientboundCustomPayloadPacket p -> {
                if (p.payload() instanceof Tick tick) {
                    if (changedDimension != null) {
                        // How many chunks one tick holds depends on how fast the machine loads them.
                    probes.changedDimension(changedDimension,
                        packets.describe().stream().filter(name -> !name.contains("chunk_batch") && !name.startsWith("level_chunk")).toList());
                        changedDimension = null;
                    }
                    packets.clear();
                    if (tick.number() == 0) {
                        beenElsewhere = false;
                    }
                    probes.tickEnded(tick.number());
                    observations.tickEnded(tick.number());
                    if (tick.number() == 0) {
                        clicks.forget();
                        faults.startAgain();
                    }
                }
            }
            case ClientboundLoginPacket p -> {
                serverView = p.chunkRadius();
                if (view != DEFAULT_VIEW && serverView < view) {
                    joined.completeExceptionally(RequestError.unsupported(
                        "the test needs a view distance of " + view + " chunks, and the server has " + serverView));
                    return;
                }
                entityId = p.playerId();
                probes.entities.self(entityId, name);
                probes.gameMode(p.commonPlayerSpawnInfo().gameType());
                welcome.dimension = p.commonPlayerSpawnInfo().dimension().identifier().toShortString();
                dimension = welcome.dimension;
                if (!dimension.equals("overworld")) {
                    probes.changedDimension(dimension, List.of());
                }
                welcome.gameMode = p.commonPlayerSpawnInfo().gameType().getName();
                enterWorld(p.commonPlayerSpawnInfo().dimensionType().value());
            }
            case ClientboundRespawnPacket p -> {
                String entered = p.commonPlayerSpawnInfo().dimension().identifier().toShortString();
                PositionMoveRotation before = p.shouldKeep(ClientboundRespawnPacket.KEEP_ENTITY_DATA) ? position : null;
                if (!entered.equals(dimension)) {
                    leaveWorld();
                    probes.entities.forgetOthers();
                    changedDimension = entered;
                }
                dimension = entered;
                sneaking = false;
                sprinting = false;
                keys = Set.of();
                if (!p.shouldKeep(ClientboundRespawnPacket.KEEP_ENTITY_DATA)) {
                    probes.entities.selfAgain(entityId);
                }
                probes.gameMode(p.commonPlayerSpawnInfo().gameType());
                enterWorld(p.commonPlayerSpawnInfo().dimensionType().value());
                if (before != null) {
                    carried = new PositionMoveRotation(Vec3.ZERO, before.deltaMovement(), before.yRot(), before.xRot());
                }
            }
            case ClientboundPlayerPositionPacket p -> {
                position = PositionMoveRotation.calculateAbsolute(
                    position != null ? position : carried != null ? carried : new PositionMoveRotation(Vec3.ZERO, Vec3.ZERO, 0, 0),
                    p.change(), p.relatives());
                carried = null;
                probes.moved(name, position);
                Vec3 at = position.position();
                if (welcome.pos == null) {
                    welcome.pos = new double[] {at.x, at.y, at.z};
                    welcome.yaw = position.yRot();
                    welcome.pitch = position.xRot();
                }
                play(new ServerboundAcceptTeleportationPacket(p.id(), at.x, at.y, at.z, position.yRot(), position.xRot()));
                checkLoaded();
            }
            case ClientboundChunkBatchStartPacket p -> insideBatch = true;
            case ClientboundLevelChunkWithLightPacket p -> {
                chunks.load(p);
                // What the player finds in a dimension that they have gone to is news to them, unlike the scene at a join.
                if (beenElsewhere && keepsBlocks()) {
                    chunks.solid(p.x(), p.z(), this::seen);
                }
                // Paper sends chunks one by one, without batches.
                if (!insideBatch) {
                    checkLoaded();
                }
            }
            case ClientboundLightUpdatePacket p -> chunks.relight(p);
            case ClientboundSetChunkCacheCenterPacket p -> chunks.center(p.getX(), p.getZ());
            case ClientboundBlockChangedAckPacket p -> clicks.acknowledged(p.sequence(), chunks);
            case ClientboundForgetLevelChunkPacket p -> chunks.forget(p.pos()).ifPresent(pos -> observations.losesSight(pos, true));
            case ClientboundChunkBatchFinishedPacket p -> {
                insideBatch = false;
                play(new ServerboundChunkBatchReceivedPacket(CHUNKS_PER_TICK));
                checkLoaded();
            }
            case ClientboundBlockUpdatePacket p -> blockChanged(p.getPos(), p.getBlockState());
            case ClientboundSectionBlocksUpdatePacket p -> p.runUpdates(this::blockChanged);
            case ClientboundSystemChatPacket p -> message(p.content());
            case ClientboundDisguisedChatPacket p -> message(p.chatType().decorate(p.message()));
            case ClientboundPlayerChatPacket p -> message(
                p.chatType().decorate(p.unsignedContent().orElseGet(() -> Component.literal(p.body().content()))));
            case ClientboundStartConfigurationPacket p -> {
                play(ServerboundConfigurationAcknowledgedPacket.INSTANCE);
                connection.setupInboundProtocol(
                    ConfigurationProtocols.CLIENTBOUND,
                    listener(ClientConfigurationPacketListener.class, ConnectionProtocol.CONFIGURATION));
                connection.setupOutboundProtocol(ConfigurationProtocols.SERVERBOUND);
            }
            default -> {
                handleCommon(packet, true);
                probes.handle(packet);
            }
        }
    }

    private void leaveWorld() {
        if (keepsBlocks()) {
            chunks.solid((pos, state) -> seen(pos, "minecraft:air"));
        }
        beenElsewhere = true;
    }

    private boolean keepsBlocks() {
        return watch == null && !observations.isFull();
    }

    private void seen(BlockPos pos, String state) {
        var event = new JsonObject();
        event.addProperty("kind", "block");
        var at = new JsonArray();
        List.of(pos.getX(), pos.getY(), pos.getZ()).forEach(at::add);
        event.add("pos", at);
        event.addProperty("state", state);
        observations.add(event);
    }

    private void enterWorld(DimensionType dimension) {
        chunks = new Chunks(registries, dimension, faults);
        loaded = false;
        position = null;
    }

    private void checkLoaded() {
        if (loaded || position == null) {
            return;
        }
        ChunkPos here = new ChunkPos(SectionPos.blockToSectionCoord(position.position().x), SectionPos.blockToSectionCoord(position.position().z));
        // Servers may send less than a view of 2, but a test that asks for a larger one needs all of it.
        if (view == DEFAULT_VIEW ? chunks.hasAround(here, Math.min(LOADED_RADIUS, serverView)) : chunks.hasAll(ChunkTrackingView.of(here, view))) {
            loaded = true;
            play(new ServerboundPlayerLoadedPacket());
            joined.complete(new Acted(sent));
        }
    }

    private void blockChanged(BlockPos pos, BlockState state) {
        boolean changed = chunks.set(pos, state);
        if (watch != null) {
            if (watch.isWatched(pos, changed)) {
                watch.add(pos.immutable(), Chunks.describe(state));
            }
            return;
        }
        if (chunks.isAtEdge(pos)) {
            observations.losesSight(pos, false);
        }
        var event = new JsonObject();
        event.addProperty("kind", "block");
        var at = new JsonArray();
        List.of(pos.getX(), pos.getY(), pos.getZ()).forEach(at::add);
        event.add("pos", at);
        event.addProperty("state", Chunks.describe(state));
        observations.add(event);
    }

    private void message(Component text) {
        if (watch != null) {
            return;
        }
        var event = new JsonObject();
        event.addProperty("kind", "message");
        event.addProperty("text", text.getString());
        event.addProperty("keys", Messages.describe(text));
        observations.add(event);
    }

    private static String causes(Throwable error) {
        List<String> causes = new ArrayList<>();
        for (Throwable cause = error; cause != null && causes.size() < 5; cause = cause.getCause()) {
            causes.add(cause.toString());
        }
        return String.join(", caused by ", causes);
    }

    private void disconnect(String reason) {
        disconnectReason = reason;
        connection.disconnect(Component.literal(reason));
    }

    private void connectionLost() {
        lost = true;
        DisconnectionDetails details = connection.getDisconnectionDetails();
        String reason = failure != null ? "the test player failed: " + failure
            : disconnectReason != null ? disconnectReason
            : details != null ? details.reason().getString() : "the server closed the connection";
        observations.lost(reason);
        joined.completeExceptionally(RequestError.invalid(name + " could not join: " + reason));
    }
}
