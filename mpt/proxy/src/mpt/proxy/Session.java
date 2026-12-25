package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Map;
import net.minecraft.core.BlockPos;
import net.minecraft.network.ConnectionProtocol;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.ProtocolInfo;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.PacketFlow;
import net.minecraft.network.protocol.common.ClientboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.ClientboundUpdateTagsPacket;
import net.minecraft.network.protocol.common.ServerboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.network.protocol.common.custom.DiscardedPayload;
import net.minecraft.network.protocol.configuration.ClientboundFinishConfigurationPacket;
import net.minecraft.network.protocol.configuration.ClientboundRegistryDataPacket;
import net.minecraft.network.protocol.configuration.ConfigurationProtocols;
import net.minecraft.network.protocol.configuration.ServerboundFinishConfigurationPacket;
import net.minecraft.network.protocol.game.ClientboundChunksBiomesPacket;
import net.minecraft.network.protocol.game.ClientboundLevelChunkWithLightPacket;
import net.minecraft.network.protocol.game.ClientboundLightUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundLoginPacket;
import net.minecraft.network.protocol.game.ClientboundRespawnPacket;
import net.minecraft.network.protocol.game.ClientboundSectionBlocksUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundStartConfigurationPacket;
import net.minecraft.network.protocol.game.CommonPlayerSpawnInfo;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.network.protocol.game.ServerboundConfigurationAcknowledgedPacket;
import net.minecraft.network.protocol.handshake.ClientIntent;
import net.minecraft.network.protocol.handshake.ClientIntentionPacket;
import net.minecraft.network.protocol.handshake.HandshakeProtocols;
import net.minecraft.network.protocol.login.ClientboundLoginFinishedPacket;
import net.minecraft.network.protocol.login.ConnectionOptionsPacket;
import net.minecraft.network.protocol.login.LoginProtocols;
import net.minecraft.network.protocol.login.ServerboundLoginAcknowledgedPacket;
import net.minecraft.network.protocol.login.ServerboundOptionsAppliedPacket;
import net.minecraft.network.protocol.status.StatusProtocols;
import net.minecraft.world.level.dimension.DimensionType;

/** Follows the phases of one connection and decodes its packets. Knows nothing about sockets or files. */
final class Session {
    static final String TICK_CHANNEL = "mpt:tick";

    /** `error` and `data` can both be present, for example when bytes were left over. */
    record Decoded(String phase, int id, String name, JsonElement data, String error, Packet<?> packet) {}

    private static final GameProtocols.Context EVERYTHING_ALLOWED = new GameProtocols.Context() {
        @Override
        public boolean hasInfiniteMaterials() {
            return true;
        }

        @Override
        public boolean canUseCommandBlocks() {
            return true;
        }
    };

    static final Map<ConnectionProtocol, Map<PacketFlow, Map<Integer, String>>> NAMES = names();

    private final Map<Direction, ProtocolInfo<?>> protocols = new EnumMap<>(Direction.class);
    private final Map<Direction, Boolean> compressed = new EnumMap<>(Direction.class);
    private final Registries registries = new Registries();
    private final Describe describe = new Describe(registries);
    private byte agreedOptions;
    private boolean encrypted;
    private Chunks chunks;

    Session() {
        protocols.put(Direction.TO_SERVER, HandshakeProtocols.SERVERBOUND);
    }

    boolean encrypted() {
        return encrypted;
    }

    boolean compressed(Direction direction) {
        return compressed.getOrDefault(direction, false);
    }

    Registries registries() {
        return registries;
    }

    String phase(Direction direction) {
        ProtocolInfo<?> protocol = protocols.get(direction);
        return protocol == null ? "handshake" : phase(protocol.id());
    }

    private static String phase(ConnectionProtocol protocol) {
        return protocol == ConnectionProtocol.HANDSHAKING ? "handshake" : protocol.id();
    }

    Decoded decode(Direction direction, byte[] bytes) {
        ProtocolInfo<?> protocol = protocols.get(direction);
        String phase = phase(direction);
        int id = -1;
        String name = "unknown";
        Packet<?> packet = null;
        JsonElement data = null;
        String error = null;
        try {
            id = Frames.readVarInt(bytes, new int[1]);
            if (protocol == null) {
                throw new IllegalStateException("nothing can be sent before the handshake");
            }
            String known = NAMES.get(protocol.id()).get(protocol.flow()).get(id);
            if (known == null) {
                throw new IllegalStateException("no packet has this id");
            }
            name = known;
            ByteBuf buffer = Unpooled.wrappedBuffer(bytes);
            packet = (Packet<?>) protocol.codec().decode(buffer);
            data = describe(packet, bytes);
            if (buffer.isReadable()) {
                error = buffer.readableBytes() + " bytes left over";
            }
        } catch (Exception | LinkageError | StackOverflowError e) {
            error = reason(e);
        }
        if (packet != null) {
            try {
                follow(packet);
            } catch (Exception e) {
                error = "the following packets may not decode: " + reason(e);
            }
        }
        return new Decoded(phase, id, name, data, error, packet);
    }

    private JsonElement describe(Packet<?> packet, byte[] bytes) {
        return switch (packet) {
            case ClientboundLevelChunkWithLightPacket chunk -> chunks().chunk(chunk);
            case ClientboundChunksBiomesPacket biomes -> chunks().biomes(biomes);
            case ClientboundLightUpdatePacket light -> {
                JsonObject object = new JsonObject();
                object.add("pos", Describe.numbers(light.x(), light.z()));
                object.add("light", chunks().light(light.lightData()));
                yield object;
            }
            case ClientboundSectionBlocksUpdatePacket update -> {
                JsonObject blocks = new JsonObject();
                update.runUpdates((pos, state) -> blocks.addProperty(position(pos), Describe.block(state)));
                yield single("blocks", blocks);
            }
            case ClientboundUpdateTagsPacket tags -> tags(tags);
            case ClientboundCustomPayloadPacket custom -> payload(custom.payload(), bytes);
            case ServerboundCustomPayloadPacket custom -> payload(custom.payload(), bytes);
            default -> describe.of(packet);
        };
    }

    private static String position(BlockPos pos) {
        return pos.getX() + " " + pos.getY() + " " + pos.getZ();
    }

    private static JsonObject single(String name, JsonElement value) {
        JsonObject object = new JsonObject();
        object.add(name, value);
        return object;
    }

    private Chunks chunks() {
        if (chunks == null) {
            throw new IllegalStateException("the dimension is not known, no login packet was decoded");
        }
        return chunks;
    }

    private JsonObject tags(ClientboundUpdateTagsPacket packet) {
        Map<String, JsonElement> sorted = new java.util.TreeMap<>();
        packet.tags().forEach((registry, payload) -> {
            Map<String, Object> tags = new HashMap<>();
            payload.tags().forEach((tag, ids) -> tags.put(Describe.name(tag), registries.memberNames(registry, ids)));
            sorted.put(Describe.name(registry.identifier()), describe.of(tags));
        });
        JsonObject object = new JsonObject();
        sorted.forEach(object::add);
        return object;
    }

    /** Mojang's fallback throws the content of unknown channels away. */
    private JsonElement payload(CustomPacketPayload payload, byte[] bytes) {
        JsonObject object = new JsonObject();
        object.add("channel", describe.of(payload.type().id()));
        if (!(payload instanceof DiscardedPayload)) {
            object.add("payload", describe.of(payload));
            return object;
        }
        FriendlyByteBuf buffer = new FriendlyByteBuf(Unpooled.wrappedBuffer(bytes));
        buffer.readVarInt();
        String channel = buffer.readIdentifier().toString();
        if (channel.equals(TICK_CHANNEL) && buffer.readableBytes() == Long.BYTES) {
            object.addProperty("tick", buffer.readLong());
        } else {
            object.addProperty("hex", HexFormat.of().formatHex(ByteBufUtil.getBytes(buffer)));
        }
        return object;
    }

    private void follow(Packet<?> packet) {
        switch (packet) {
            case ClientIntentionPacket intention -> {
                boolean status = intention.intention() == ClientIntent.STATUS;
                protocols.put(Direction.TO_SERVER, status ? StatusProtocols.SERVERBOUND : LoginProtocols.SERVERBOUND);
                protocols.put(Direction.TO_CLIENT, status ? StatusProtocols.CLIENTBOUND : LoginProtocols.CLIENTBOUND);
            }
            case ClientboundLoginFinishedPacket finished -> {
                protocols.put(Direction.TO_CLIENT, ConfigurationProtocols.CLIENTBOUND);
                agree(finished);
            }
            case ConnectionOptionsPacket options -> agree(options);
            case ServerboundOptionsAppliedPacket ignored -> apply(Direction.TO_SERVER);
            case ServerboundLoginAcknowledgedPacket ignored -> {
                protocols.put(Direction.TO_SERVER, ConfigurationProtocols.SERVERBOUND);
                apply(Direction.TO_SERVER);
            }
            case ClientboundRegistryDataPacket data -> registries.add(data);
            case ClientboundUpdateTagsPacket tags -> registries.add(tags);
            case ClientboundFinishConfigurationPacket ignored -> {
                try {
                    registries.finish();
                } finally {
                    var decorator = RegistryFriendlyByteBuf.decorator(registries.access());
                    protocols.put(Direction.TO_CLIENT, GameProtocols.CLIENTBOUND_TEMPLATE.bind(decorator));
                }
            }
            case ServerboundFinishConfigurationPacket ignored -> {
                var decorator = RegistryFriendlyByteBuf.decorator(registries.access());
                protocols.put(Direction.TO_SERVER, GameProtocols.SERVERBOUND_TEMPLATE.bind(decorator, EVERYTHING_ALLOWED));
            }
            case ClientboundStartConfigurationPacket ignored -> protocols.put(Direction.TO_CLIENT, ConfigurationProtocols.CLIENTBOUND);
            case ServerboundConfigurationAcknowledgedPacket ignored ->
                    protocols.put(Direction.TO_SERVER, ConfigurationProtocols.SERVERBOUND);
            case ClientboundLoginPacket login -> enter(login.commonPlayerSpawnInfo());
            case ClientboundRespawnPacket respawn -> enter(respawn.commonPlayerSpawnInfo());
            default -> {}
        }
    }

    /** The server uses the new options right after this packet, the client right after its answer. */
    private void agree(ConnectionOptionsPacket packet) {
        agreedOptions = packet.options();
        apply(Direction.TO_CLIENT);
    }

    private void apply(Direction direction) {
        if (ConnectionOptionsPacket.isCompression(agreedOptions)) {
            compressed.put(direction, true);
        }
        if (ConnectionOptionsPacket.isEncryption(agreedOptions)) {
            encrypted = true;
        }
    }

    private void enter(CommonPlayerSpawnInfo spawn) {
        DimensionType dimension = spawn.dimensionType().value();
        chunks = new Chunks(describe, registries, dimension);
    }

    private static String reason(Throwable error) {
        Throwable cause = error;
        while (cause.getCause() != null) {
            cause = cause.getCause();
        }
        String message = String.valueOf(cause.getMessage()).lines().findFirst().orElse("");
        return cause.getClass().getSimpleName() + ": " + message;
    }

    private static Map<ConnectionProtocol, Map<PacketFlow, Map<Integer, String>>> names() {
        Map<ConnectionProtocol, Map<PacketFlow, Map<Integer, String>>> names = new EnumMap<>(ConnectionProtocol.class);
        for (ProtocolInfo.DetailsProvider provider : new ProtocolInfo.DetailsProvider[] {
            HandshakeProtocols.SERVERBOUND_TEMPLATE, StatusProtocols.SERVERBOUND_TEMPLATE, StatusProtocols.CLIENTBOUND_TEMPLATE,
            LoginProtocols.SERVERBOUND_TEMPLATE, LoginProtocols.CLIENTBOUND_TEMPLATE, ConfigurationProtocols.SERVERBOUND_TEMPLATE,
            ConfigurationProtocols.CLIENTBOUND_TEMPLATE, GameProtocols.SERVERBOUND_TEMPLATE, GameProtocols.CLIENTBOUND_TEMPLATE,
        }) {
            ProtocolInfo.Details details = provider.details();
            details.listPackets((type, id) -> names
                    .computeIfAbsent(details.id(), key -> new EnumMap<>(PacketFlow.class))
                    .computeIfAbsent(details.flow(), key -> new HashMap<>())
                    .put(id, type.id().getPath()));
        }
        return names;
    }
}
