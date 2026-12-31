package mpt.player;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BiConsumer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.SectionPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.protocol.game.ClientboundLevelChunkWithLightPacket;
import net.minecraft.network.protocol.game.ClientboundLightUpdatePacket;
import net.minecraft.server.level.ChunkTrackingView;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.chunk.LevelChunkSection;
import net.minecraft.world.level.chunk.PalettedContainerFactory;
import net.minecraft.world.level.dimension.DimensionType;

/** The blocks as this player knows them. */
final class Chunks {
    private static final Map<BlockState, String> DESCRIPTIONS = new ConcurrentHashMap<>();

    private final Map<Long, LevelChunkSection[]> loaded = new HashMap<>();
    private final Map<Long, Light> lights = new HashMap<>();
    private final PalettedContainerFactory containers;
    private final int minSection;
    private final int sectionCount;
    private final boolean hasSky;
    private final Faults faults;
    private int[] center = {0, 0};

    Chunks(RegistryAccess registries, DimensionType dimension, Faults faults) {
        this.faults = faults;
        containers = PalettedContainerFactory.create(registries);
        minSection = SectionPos.blockToSectionCoord(dimension.minY());
        sectionCount = dimension.height() >> 4;
        hasSky = dimension.hasSkyLight();
    }

    void load(ClientboundLevelChunkWithLightPacket packet) {
        var data = packet.chunkData().getReadBuffer();
        var sections = new LevelChunkSection[sectionCount];
        for (int i = 0; i < sectionCount; i++) {
            sections[i] = new LevelChunkSection(containers);
            int claimed = data.getShort(data.readerIndex());
            sections[i].read(data);
            int counted = solidBlocks(sections[i]);
            if (counted != claimed) {
                faults.add(name(packet.x(), packet.z()) + " claims " + claimed + " blocks in section " + i + " and has " + counted);
            }
        }
        if (data.isReadable()) {
            faults.add(name(packet.x(), packet.z()) + " has " + data.readableBytes() + " bytes too many");
        }
        var light = packet.lightData();
        if (light.skyUpdates().size() != light.skyYMask().cardinality() || light.blockUpdates().size() != light.blockYMask().cardinality()) {
            faults.add(name(packet.x(), packet.z()) + " has light for other sections than it says");
        }
        var known = new Light(sectionCount, hasSky);
        known.take(light);
        lights.put(ChunkPos.pack(packet.x(), packet.z()), known);
        if (loaded.put(ChunkPos.pack(packet.x(), packet.z()), sections) != null) {
            faults.add(name(packet.x(), packet.z()) + " was sent twice");
        }
    }

    void relight(ClientboundLightUpdatePacket packet) {
        var light = lights.get(ChunkPos.pack(packet.x(), packet.z()));
        if (light == null) {
            faults.add(name(packet.x(), packet.z()) + " gets light and was never sent");
        } else {
            light.take(packet.lightData());
        }
    }

    private static int solidBlocks(LevelChunkSection section) {
        int[] count = {0};
        section.getStates().count((state, times) -> count[0] += state.isAir() ? 0 : times);
        return count[0];
    }

    private static String name(int x, int z) {
        return "chunk " + x + " " + z;
    }

    void center(int x, int z) {
        center = new int[] {x, z};
    }

    record Received(int chunks, int[] center, Set<String> biomes, List<String> faults) {}

    Received describe() {
        var biomes = new TreeSet<String>();
        loaded.values().forEach(sections -> Arrays.stream(sections).forEach(section ->
            section.getBiomes().getAll(biome -> biomes.add(biome.unwrapKey().orElseThrow().identifier().toShortString()))));
        return new Received(loaded.size(), center, biomes, faults.found());
    }

    /** Returns a position in the chunk that is not empty, if there is one. */
    Optional<BlockPos> forget(ChunkPos pos) {
        LevelChunkSection[] sections = loaded.remove(pos.pack());
        lights.remove(pos.pack());
        if (sections == null) {
            faults.add(name(pos.x(), pos.z()) + " was taken away and never sent");
        }
        for (int i = 0; sections != null && i < sections.length; i++) {
            if (!sections[i].hasOnlyAir()) {
                return Optional.of(firstBlock(sections[i], new BlockPos(pos.getMinBlockX(), (minSection + i) << 4, pos.getMinBlockZ())));
            }
        }
        return Optional.empty();
    }

    private static BlockPos firstBlock(LevelChunkSection section, BlockPos corner) {
        for (BlockPos at : BlockPos.betweenClosed(0, 0, 0, 15, 15, 15)) {
            if (!section.getBlockState(at.getX(), at.getY(), at.getZ()).isAir()) {
                return corner.offset(at);
            }
        }
        throw new IllegalStateException("a section says that it is not empty, but it is");
    }

    /** Whether something that goes on from here may go where the player has no chunk. */
    boolean isAtEdge(BlockPos pos) {
        return Direction.Plane.HORIZONTAL.stream().anyMatch(side -> !loaded.containsKey(ChunkPos.pack(pos.relative(side))));
    }

    boolean hasAll(ChunkTrackingView view) {
        var complete = new AtomicBoolean(true);
        view.forEach(pos -> complete.compareAndSet(true, loaded.containsKey(pos.pack())));
        return complete.get();
    }

    boolean hasAround(ChunkPos center, int radius) {
        for (int x = center.x() - radius; x <= center.x() + radius; x++) {
            for (int z = center.z() - radius; z <= center.z() + radius; z++) {
                if (!loaded.containsKey(ChunkPos.pack(x, z))) {
                    return false;
                }
            }
        }
        return true;
    }

    /** Null outside the loaded chunks. */
    BlockState get(BlockPos pos) {
        LevelChunkSection[] sections = loaded.get(ChunkPos.pack(pos));
        int index = SectionPos.blockToSectionCoord(pos.getY()) - minSection;
        if (sections == null || index < 0 || index >= sections.length) {
            return null;
        }
        return sections[index].getBlockState(pos.getX() & 15, pos.getY() & 15, pos.getZ() & 15);
    }

    /** Returns whether the block was another one before. */
    boolean set(BlockPos pos, BlockState state) {
        LevelChunkSection[] sections = loaded.get(ChunkPos.pack(pos));
        int index = SectionPos.blockToSectionCoord(pos.getY()) - minSection;
        if (sections == null || index < 0 || index >= sections.length) {
            faults.add("a block changed at " + pos.toShortString() + ", where no chunk was sent");
            return false;
        }
        return sections[index].setBlockState(pos.getX() & 15, pos.getY() & 15, pos.getZ() & 15, state) != state;
    }

    int minY() {
        return SectionPos.sectionToBlockCoord(minSection);
    }

    int height() {
        return sectionCount << 4;
    }

    List<Map<String, Object>> solid() {
        List<Map<String, Object>> blocks = new ArrayList<>();
        loaded.keySet().forEach(chunk -> solid(chunk, (pos, state) ->
            blocks.add(Map.of("pos", new int[] {pos.getX(), pos.getY(), pos.getZ()}, "state", state))));
        return blocks;
    }

    void solid(BiConsumer<BlockPos, String> found) {
        loaded.keySet().forEach(chunk -> solid(chunk, found));
    }

    void solid(int x, int z, BiConsumer<BlockPos, String> found) {
        solid(ChunkPos.pack(x, z), found);
    }

    private void solid(long chunk, BiConsumer<BlockPos, String> found) {
        var sections = loaded.get(chunk);
        for (int i = 0; i < sections.length; i++) {
            if (sections[i].hasOnlyAir()) {
                continue;
            }
            for (int at = 0; at < 4096; at++) {
                int x = at & 15;
                int z = at >> 4 & 15;
                int y = at >> 8;
                BlockState state = sections[i].getBlockState(x, y, z);
                if (!state.isAir()) {
                    var pos = new BlockPos(
                        (ChunkPos.getX(chunk) << 4) + x, ((minSection + i) << 4) + y, (ChunkPos.getZ(chunk) << 4) + z);
                    found.accept(pos, describe(state));
                }
            }
        }
    }

    /**
     * Runs of equal states with y fastest, then z, then x: a number in `states` and how often it follows, in turns. `light` has
     * runs, too, see `Light`.
     */
    record Column(List<String> states, List<Integer> runs, List<Integer> light) {}

    /** Without states if the player does not have this chunk. */
    Column column(int x, int z) {
        LevelChunkSection[] sections = loaded.get(ChunkPos.pack(x, z));
        var column = new Column(new ArrayList<>(), new ArrayList<>(), sections == null ? List.of() : lights.get(ChunkPos.pack(x, z)).runs());
        for (int at = 0; sections != null && at < 256 * height(); at++) {
            int y = at % height();
            BlockState state = sections[y >> 4].getBlockState(at / height() >> 4, y & 15, at / height() & 15);
            String name = describe(state);
            int number = column.states.indexOf(name);
            if (number < 0) {
                number = column.states.size();
                column.states.add(name);
            }
            int last = column.runs.size() - 1;
            if (last > 0 && column.runs.get(last - 1) == number) {
                column.runs.set(last, column.runs.get(last) + 1);
            } else {
                column.runs.add(number);
                column.runs.add(1);
            }
        }
        return column;
    }

    /** `lever[face=floor,facing=north,powered=false]` */
    static String describe(BlockState state) {
        return DESCRIPTIONS.computeIfAbsent(state, s -> {
            String name = BuiltInRegistries.BLOCK.getKey(s.getBlock()).toShortString();
            List<String> properties =
                s.getProperties().stream().map(property -> property.getName() + "=" + value(s, property)).sorted().toList();
            return properties.isEmpty() ? name : name + "[" + String.join(",", properties) + "]";
        });
    }

    private static <T extends Comparable<T>> String value(BlockState state, Property<T> property) {
        return property.getName(state.getValue(property));
    }
}
