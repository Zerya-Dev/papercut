package mpt.player;

import io.netty.buffer.ByteBuf;
import net.minecraft.network.ConnectionProtocol;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.PacketListener;
import net.minecraft.network.ProtocolInfo;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.BundlerInfo;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.PacketFlow;
import net.minecraft.network.protocol.common.ClientboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.CommonPacketTypes;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.resources.Identifier;

/** The marker `mpt:tick`. Mojang's codec skips the content of payloads it does not know. */
record Tick(long number) implements CustomPacketPayload {
    private static final Identifier ID = Identifier.fromNamespaceAndPath("mpt", "tick");
    private static final int PACKET_ID = customPayloadId();

    @Override
    public Type<Tick> type() {
        return new Type<>(ID);
    }

    static <T extends PacketListener> ProtocolInfo<T> readableIn(ProtocolInfo<T> protocol) {
        return new ProtocolInfo<>() {
            private final StreamCodec<ByteBuf, Packet<? super T>> codec = new Codec<>(protocol.codec());

            @Override
            public ConnectionProtocol id() {
                return protocol.id();
            }

            @Override
            public PacketFlow flow() {
                return protocol.flow();
            }

            @Override
            public StreamCodec<ByteBuf, Packet<? super T>> codec() {
                return codec;
            }

            @Override
            public BundlerInfo bundlerInfo() {
                return protocol.bundlerInfo();
            }
        };
    }

    private record Codec<T extends PacketListener>(StreamCodec<ByteBuf, Packet<? super T>> mojang)
        implements StreamCodec<ByteBuf, Packet<? super T>> {
        @Override
        @SuppressWarnings("unchecked")
        public Packet<? super T> decode(ByteBuf in) {
            int start = in.readerIndex();
            var buffer = new FriendlyByteBuf(in);
            if (buffer.readVarInt() == PACKET_ID && buffer.readIdentifier().equals(ID)) {
                return (Packet<? super T>) (Packet<?>) new ClientboundCustomPayloadPacket(new Tick(buffer.readLong()));
            }
            in.readerIndex(start);
            return mojang.decode(in);
        }

        @Override
        public void encode(ByteBuf out, Packet<? super T> packet) {
            mojang.encode(out, packet);
        }
    }

    private static int customPayloadId() {
        int[] found = {-1};
        GameProtocols.CLIENTBOUND_TEMPLATE.details().listPackets((type, id) -> {
            if (type.equals(CommonPacketTypes.CLIENTBOUND_CUSTOM_PAYLOAD)) {
                found[0] = id;
            }
        });
        return found[0];
    }
}
