package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import io.netty.buffer.Unpooled;
import java.util.BitSet;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.game.ClientboundChunksBiomesPacket;
import net.minecraft.network.protocol.game.ClientboundLevelChunkPacketData;
import net.minecraft.network.protocol.game.ClientboundLevelChunkWithLightPacket;
import net.minecraft.network.protocol.game.ClientboundLightUpdatePacketData;
import net.minecraft.util.Mth;
import net.minecraft.util.SimpleBitStorage;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunkSection;
import net.minecraft.world.level.chunk.PalettedContainerFactory;
import net.minecraft.world.level.dimension.DimensionType;

/** Opens the byte arrays inside chunk packets, which Mojang's codecs leave packed. */
final class Chunks {
    private final Describe describe;
    private final PalettedContainerFactory containers;
    private final int minSection;
    private final int height;

    Chunks(Describe describe, Registries registries, DimensionType dimension) {
        this.describe = describe;
        this.containers = PalettedContainerFactory.create(registries.access());
        this.minSection = dimension.minY() >> 4;
        this.height = dimension.height();
    }

    JsonObject chunk(ClientboundLevelChunkWithLightPacket packet) {
        ClientboundLevelChunkPacketData data = packet.chunkData();
        JsonObject object = new JsonObject();
        object.add("pos", Describe.numbers(packet.x(), packet.z()));
        FriendlyByteBuf buffer = data.getReadBuffer();
        JsonArray sections = new JsonArray();
        for (int i = 0; i < height >> 4; i++) {
            JsonObject described = new JsonObject();
            described.addProperty("y", minSection + i);
            described.addProperty("blockCount", buffer.getShort(buffer.readerIndex()));
            described.addProperty("fluidCount", buffer.getShort(buffer.readerIndex() + Short.BYTES));
            boolean uniform = buffer.getByte(buffer.readerIndex() + 2 * Short.BYTES) == 0;
            LevelChunkSection section = new LevelChunkSection(containers);
            section.read(buffer);
            BlockState first = section.getBlockState(0, 0, 0);
            described.add("blocks", Runs.encode(4096, at -> uniform ? first : section.getBlockState(at & 15, at >> 8, at >> 4 & 15),
                    Chunks::block));
            described.add("biomes", biomes(section));
            sections.add(described);
        }
        requireEmpty(buffer);
        object.add("sections", sections);
        JsonObject heightmaps = new JsonObject();
        new TreeMap<>(data.getHeightmaps()).forEach((type, packed) -> {
            SimpleBitStorage heights = new SimpleBitStorage(Mth.ceillog2(height + 1), 256, packed);
            heightmaps.add(type.getSerializedName(), Runs.encode(256, at -> heights.get(at) + minSection * 16, JsonPrimitive::new));
        });
        object.add("heightmaps", heightmaps);
        JsonObject blockEntities = new JsonObject();
        TreeMap<String, JsonElement> byPosition = new TreeMap<>();
        data.forEachBlockEntityTag(packet.x(), packet.z(), (pos, type, tag) -> {
            JsonObject entity = new JsonObject();
            entity.add("type", describe.of(type));
            entity.add("tag", describe.of(tag));
            byPosition.put(pos.getX() + " " + pos.getY() + " " + pos.getZ(), entity);
        });
        byPosition.forEach(blockEntities::add);
        object.add("blockEntities", blockEntities);
        object.add("light", light(packet.lightData()));
        return object;
    }

    private static JsonElement block(BlockState state) {
        return new JsonPrimitive(Describe.block(state));
    }

    private JsonObject biomes(LevelChunkSection section) {
        return Runs.encode(64, i -> section.getBiome(i & 3, i >> 4, i >> 2 & 3), biome -> describe.of((Object) biome));
    }

    JsonArray biomes(ClientboundChunksBiomesPacket packet) {
        JsonArray chunks = new JsonArray();
        for (ClientboundChunksBiomesPacket.ChunkBiomeData data : packet.chunkBiomeData()) {
            FriendlyByteBuf buffer = new FriendlyByteBuf(Unpooled.wrappedBuffer(data.buffer()));
            JsonArray sections = new JsonArray();
            for (int i = 0; i < height >> 4; i++) {
                LevelChunkSection section = new LevelChunkSection(containers);
                section.readBiomes(buffer);
                JsonObject object = new JsonObject();
                object.addProperty("y", minSection + i);
                object.add("biomes", biomes(section));
                sections.add(object);
            }
            requireEmpty(buffer);
            JsonObject chunk = new JsonObject();
            chunk.add("pos", describe.of(data.pos()));
            chunk.add("sections", sections);
            chunks.add(chunk);
        }
        return chunks;
    }

    JsonObject light(ClientboundLightUpdatePacketData data) {
        JsonObject light = new JsonObject();
        light.add("sky", layers(data.skyYMask(), data.emptySkyYMask(), data.skyUpdates()));
        light.add("block", layers(data.blockYMask(), data.emptyBlockYMask(), data.blockUpdates()));
        return light;
    }

    private JsonObject layers(BitSet present, BitSet empty, List<byte[]> updates) {
        if (present.cardinality() != updates.size()) {
            throw new IllegalStateException(present.cardinality() + " light sections announced, " + updates.size() + " sent");
        }
        Map<Integer, JsonElement> sections = new TreeMap<>();
        int next = 0;
        for (int i = present.nextSetBit(0); i >= 0; i = present.nextSetBit(i + 1)) {
            byte[] nibbles = updates.get(next++);
            sections.put(minSection - 1 + i, Runs.encode(nibbles.length * 2,
                    at -> nibbles[at >> 1] >> (at & 1) * 4 & 15, JsonPrimitive::new));
        }
        for (int i = empty.nextSetBit(0); i >= 0; i = empty.nextSetBit(i + 1)) {
            sections.put(minSection - 1 + i, new JsonPrimitive(0));
        }
        JsonObject object = new JsonObject();
        sections.forEach((y, content) -> object.add(Integer.toString(y), content));
        return object;
    }

    private static void requireEmpty(FriendlyByteBuf buffer) {
        if (buffer.isReadable()) {
            throw new IllegalStateException(buffer.readableBytes() + " bytes left after the last section");
        }
    }
}
