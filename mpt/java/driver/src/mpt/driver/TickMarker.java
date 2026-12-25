package mpt.driver;

import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.Identifier;

public record TickMarker(long tick) implements CustomPacketPayload {
    public static final Identifier ID = Identifier.fromNamespaceAndPath("mpt", "tick");
    public static final Type<TickMarker> TYPE = new Type<>(ID);
    public static final StreamCodec<FriendlyByteBuf, TickMarker> CODEC =
        CustomPacketPayload.codec((marker, out) -> out.writeLong(marker.tick), in -> new TickMarker(in.readLong()));

    @Override
    public Type<TickMarker> type() {
        return TYPE;
    }
}
