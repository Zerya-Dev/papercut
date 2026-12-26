package mpt.generator;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.GenerationChunkHolder;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.WorldGenRegion;
import net.minecraft.util.StaticCache2D;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.EntityBlock;
import net.minecraft.world.level.chunk.ChunkAccess;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.status.ChunkPyramid;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.chunk.status.ChunkStep;
import net.minecraft.world.level.levelgen.structure.Structure;
import net.minecraft.world.level.levelgen.structure.structures.JungleTempleStructure;
import net.minecraft.world.level.levelgen.structure.structures.StrongholdStructure;
import net.minecraft.world.ticks.ProtoChunkTicks;
import net.minecraft.world.ticks.TickContainerAccess;

/** The features of a chunk and the eight around it, one chunk after the other on fresh terrain. */
final class Decoration {
    /** How far the game looks around a chunk for structures. The chunks out there stay empty. */
    static final int REACH = ChunkStatus.MAX_STRUCTURE_DISTANCE;
    private static final ChunkStep STEP = ChunkPyramid.GENERATION_PYRAMID.getStepTo(ChunkStatus.FEATURES);
    private static final Comparator<BlockPos> BY_COLUMN =
        Comparator.<BlockPos>comparingInt(pos -> pos.getX()).thenComparingInt(pos -> pos.getZ()).thenComparingInt(pos -> pos.getY());

    final ChunkPos middle;
    private final World world;
    /** Null without structures. */
    private final Structures structures;
    private final ServerLevel level;
    private final Map<ChunkPos, ProtoChunk> chunks = new HashMap<>();

    interface Observer {
        /** After each placed feature, also when it changed nothing. */
        void placed(ChunkPos chunk, String feature);

        /** The same for each structure that touches the chunk. */
        void placed(ChunkPos chunk, Structure structure);
    }

    Decoration(World world, ChunkPos middle) {
        this.world = world;
        this.middle = middle;
        structures = world.structures == null ? null : world.structures.copy();
        level = FakeLevel.of(world, structures);
        for (var pos : around(middle, 2)) {
            var chunk = new ChunkLayers(world, pos).build();
            if (structures != null) {
                structures.addTo(chunk);
            }
            chunk.setPersistedStatus(ChunkStatus.TERRAIN);
            chunks.put(pos, chunk);
        }
    }

    /** Calls this after each feature and structure. */
    void run(Runnable placed) {
        run(new Observer() {
            @Override
            public void placed(ChunkPos chunk, String feature) {
                placed.run();
            }

            @Override
            public void placed(ChunkPos chunk, Structure structure) {
                placed.run();
            }
        });
    }

    void run(Observer observer) {
        for (var pos : around(middle, 1)) {
            decorate(world, level, structures, chunks.get(pos), (x, z) -> {
                var place = new ChunkPos(x, z);
                return new Holder(place, chunks.containsKey(place) ? chunks.get(place) : farAway(world, structures, place));
            }, observer);
        }
    }

    /** The game only looks at the structures of these chunks. */
    static ProtoChunk farAway(World world, Structures structures, ChunkPos pos) {
        return structures == null ? world.emptyChunk(pos) : structures.starts(pos.x(), pos.z());
    }

    /** Without an observer it does only what the game does. */
    static void decorate(World world, ServerLevel level, Structures structures, ProtoChunk chunk,
            StaticCache2D.Initializer<GenerationChunkHolder> holders, Observer observer) {
        var pos = chunk.getPos();
        var around = StaticCache2D.create(pos.x(), pos.z(), REACH, holders);
        var region = new Region(level, around, chunk, structures, observer);
        var manager = structures == null ? new NoStructures() : structures.manager(region);
        if (hasSharedStones(chunk)) {
            synchronized (Decoration.class) {
                world.generator.applyBiomeDecoration(region, chunk, manager);
            }
        } else {
            world.generator.applyBiomeDecoration(region, chunk, manager);
        }
        chunk.setPersistedStatus(ChunkStatus.FEATURES);
    }

    /** Vanilla draws the stones of these in a static field, so two threads would take each other's. */
    private static boolean hasSharedStones(ProtoChunk chunk) {
        return chunk.getAllReferences().entrySet().stream().anyMatch(entry -> !entry.getValue().isEmpty()
            && (entry.getKey() instanceof StrongholdStructure || entry.getKey() instanceof JungleTempleStructure));
    }

    ProtoChunk chunk(ChunkPos pos) {
        return chunks.get(pos);
    }

    /** All blocks of the 3 x 3 chunks. */
    Box blocks() {
        var corner = new ChunkPos(middle.x() - 1, middle.z() - 1);
        return Box.ofNames(new int[] {corner.getMinBlockX(), world.minY(), corner.getMinBlockZ()},
            new int[] {48, world.height(), 48}, 1,
            (x, y, z) -> chunk(new ChunkPos(corner.x() + (x >> 4), corner.z() + (z >> 4)))
                .getSection(y >> 4).getBlockState(x & 15, y & 15, z & 15), ChunkLayers::name);
    }

    /** The light of these chunks. Nothing shines in from outside of them. */
    Box light() {
        var nine = new HashMap<ChunkPos, ProtoChunk>();
        for (var pos : around(middle, 1)) {
            nine.put(pos, chunk(pos));
        }
        return new Lights(world, middle, nine).levels();
    }

    /** A line for each block with more than its state, with the loot table that fills it later. */
    List<String> blockEntities() {
        return around(middle, 1).stream().map(this::chunk)
            .flatMap(chunk -> chunk.getBlockEntitiesPos().stream().filter(pos -> chunk.getBlockState(pos).hasBlockEntity())
                .map(pos -> Map.entry(pos.immutable(), chunk)))
            .sorted(Map.Entry.comparingByKey(BY_COLUMN))
            .map(entry -> describe(entry.getValue(), entry.getKey())).toList();
    }

    /** What happens as soon as the chunks are ready: scheduled ticks and blocks that look at their neighbours. */
    List<String> updates() {
        var found = new ArrayList<Map.Entry<BlockPos, String>>();
        for (var pos : around(middle, 1)) {
            var chunk = chunk(pos);
            var marks = chunk.getPostProcessing();
            for (var section = 0; section < marks.length; section++) {
                if (marks[section] == null) continue;
                for (var mark : marks[section]) {
                    found.add(Map.entry(ProtoChunk.unpackOffsetCoordinates(mark, chunk.getSectionYFromSectionIndex(section), pos), "mark"));
                }
            }
            addTicks(found, "block", chunk.getBlockTicks(), BuiltInRegistries.BLOCK);
            addTicks(found, "fluid", chunk.getFluidTicks(), BuiltInRegistries.FLUID);
        }
        return found.stream().sorted(Map.Entry.<BlockPos, String>comparingByKey(BY_COLUMN).thenComparing(Map.Entry.comparingByValue()))
            .map(entry -> at(entry.getKey()) + " " + entry.getValue()).toList();
    }

    private static <T> void addTicks(List<Map.Entry<BlockPos, String>> found, String kind, TickContainerAccess<T> ticks, Registry<T> names) {
        for (var tick : ((ProtoChunkTicks<T>) ticks).scheduledTicks()) {
            found.add(Map.entry(tick.pos(), kind + " " + names.getKey(tick.type()) + " " + tick.priority().getValue()));
        }
    }

    private static String at(BlockPos pos) {
        return pos.getX() + " " + pos.getY() + " " + pos.getZ();
    }

    private String describe(ProtoChunk chunk, BlockPos pos) {
        var saved = chunk.getBlockEntityNbtForSaving(pos, world.game.registries());
        // Until somebody needs it, a chunk only notes that there is one.
        var type = ((EntityBlock) chunk.getBlockState(pos).getBlock()).newBlockEntity(pos, chunk.getBlockState(pos)).getType();
        var table = saved.getStringOr("LootTable", "-");
        var seed = table.equals("-") ? "-" : String.valueOf(saved.getLongOr("LootTableSeed", 0));
        var items = saved.getListOrEmpty("Items").compoundStream().map(item ->
            item.getByteOr("Slot", (byte) 0) + ":" + item.getStringOr("id", "") + "*" + item.getIntOr("count", 1)).collect(Collectors.joining("+"));
        return String.join(" ", at(pos), String.valueOf(BuiltInRegistries.BLOCK_ENTITY_TYPE.getKey(type)), table, seed, items.isEmpty() ? "-" : items);
    }

    /** Along z first, then the next x. */
    static List<ChunkPos> around(ChunkPos middle, int radius) {
        var side = 2 * radius + 1;
        return IntStream.range(0, side * side)
            .mapToObj(at -> new ChunkPos(middle.x() - radius + at / side, middle.z() - radius + at % side)).toList();
    }

    private static final class Region extends WorldGenRegion {
        private final ChunkPos pos;
        private final Structures structures;
        private final Observer observer;
        private Supplier<String> current;

        Region(ServerLevel level, StaticCache2D<GenerationChunkHolder> holders, ChunkAccess chunk,
                Structures structures, Observer observer) {
            super(level, holders, STEP, chunk);
            pos = chunk.getPos();
            this.structures = structures;
            this.observer = observer;
        }

        /** Mobs are not compared, and some cannot be saved without a real level. */
        @Override
        public boolean addFreshEntity(Entity entity) {
            return true;
        }

        /** The game says here what it starts with, and null at the end. */
        @Override
        public void setCurrentlyGenerating(Supplier<String> next) {
            super.setCurrentlyGenerating(next);
            if (current != null && observer != null) {
                tell(current.get());
            }
            current = next;
        }

        private void tell(String done) {
            var name = done.replaceAll("^ResourceKey\\[.* / (.*)]$", "$1");
            if (!done.startsWith("ResourceKey[minecraft:worldgen/structure ")) {
                observer.placed(pos, name);
            } else if (structures.touches(pos, structures.named(name))) {
                observer.placed(pos, structures.named(name));
            }
        }
    }

    static final class Holder extends GenerationChunkHolder {
        private final ChunkAccess chunk;

        Holder(ChunkPos pos, ChunkAccess chunk) {
            super(pos);
            this.chunk = chunk;
        }

        @Override
        public ChunkAccess getChunkIfPresentUnchecked(ChunkStatus status) {
            return chunk;
        }

        @Override
        protected void addSaveDependency(CompletableFuture<?> dependency) {}

        @Override
        public int getTicketLevel() {
            return 0;
        }

        @Override
        public int getQueueLevel() {
            return 0;
        }
    }
}
