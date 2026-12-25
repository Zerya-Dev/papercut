package mpt.generator;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Holder;
import net.minecraft.core.Registry;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.level.WorldGenRegion;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelAccessor;
import net.minecraft.world.level.StructureManager;
import net.minecraft.world.level.chunk.ChunkAccess;
import net.minecraft.world.level.chunk.ChunkGeneratorStructureState;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.levelgen.WorldOptions;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.levelgen.structure.PoolElementStructurePiece;
import net.minecraft.world.level.levelgen.structure.Structure;
import net.minecraft.world.level.levelgen.structure.StructurePiece;
import net.minecraft.world.level.levelgen.structure.StructureStart;
import net.minecraft.world.level.levelgen.structure.TemplateStructurePiece;
import net.minecraft.world.level.levelgen.structure.pools.FeaturePoolElement;
import net.minecraft.world.level.levelgen.structure.pools.ListPoolElement;
import net.minecraft.world.level.levelgen.structure.pools.SinglePoolElement;
import net.minecraft.world.level.levelgen.structure.pools.StructurePoolElement;
import net.minecraft.world.level.levelgen.structure.structures.EndCityStructure;
import net.minecraft.world.level.levelgen.structure.structures.NetherFortressStructure;
import net.minecraft.world.level.levelgen.structure.structures.StrongholdStructure;

/** Where structures start and which chunks they touch, for the sets that are switched on. */
final class Structures {
    private final World world;
    private final ChunkGeneratorStructureState state;
    private final Registry<Structure> registry;
    /** The one that this is a copy of, or null. */
    private final Structures original;
    /** Vanilla notes what these have already in static fields, so two threads would disturb each other. */
    private final boolean hasSharedCounters;
    private final Region region;
    private final Map<Long, ProtoChunk> starts = new ConcurrentHashMap<>();
    private final Map<Long, ProtoChunk> references = new ConcurrentHashMap<>();

    Structures(World world, Set<String> sets) throws InvalidRequest {
        var all = world.game.world().lookupOrThrow(Registries.STRUCTURE_SET);
        for (var name : sets) {
            if (!all.containsKey(Identifier.parse(name))) {
                throw InvalidRequest.invalid("there is no structure set " + name);
            }
        }
        this.world = world;
        registry = world.game.world().lookupOrThrow(Registries.STRUCTURE);
        original = null;
        region = Region.of(this);
        state = world.generator.createState(
            all.filterElements(set -> sets.contains(String.valueOf(all.getKey(set)))), world.random, world.seed);
        state.ensureStructuresGenerated();
        hasSharedCounters = state.possibleStructureSets().stream().flatMap(set -> set.value().structures().stream())
            .map(entry -> entry.structure().value())
            .anyMatch(structure -> structure instanceof NetherFortressStructure || structure instanceof StrongholdStructure
                || structure instanceof EndCityStructure);
    }

    private Structures(Structures original) {
        this.original = original;
        world = original.world;
        registry = original.registry;
        state = original.state;
        hasSharedCounters = original.hasSharedCounters;
        region = Region.of(this);
    }

    /** Placing a structure can move its pieces, so whoever does that needs starts of its own. */
    Structures copy() {
        return new Structures(this);
    }

    void forget() {
        starts.clear();
        references.clear();
    }

    StructureManager manager() {
        return manager(region);
    }

    StructureManager manager(LevelAccessor level) {
        return new StructureManager(level, new WorldOptions(world.seed, true, false), null);
    }

    void addTo(ProtoChunk chunk) {
        chunk.setAllStarts(starts(chunk.getPos().x(), chunk.getPos().z()).getAllStarts());
        chunk.setAllReferences(references(chunk.getPos().x(), chunk.getPos().z()).getAllReferences());
    }

    /** An empty chunk that knows its starts. */
    ProtoChunk starts(int x, int z) {
        if (original != null && startsIn(original.starts(x, z)).isEmpty()) {
            return original.starts(x, z);
        }
        return starts.computeIfAbsent(ChunkPos.pack(x, z), key -> {
            var chunk = world.emptyChunk(new ChunkPos(x, z));
            if (hasSharedCounters) {
                synchronized (Structures.class) {
                    layOut(chunk);
                }
            } else {
                layOut(chunk);
            }
            chunk.setPersistedStatus(ChunkStatus.STRUCTURE_STARTS);
            return chunk;
        });
    }

    private void layOut(ProtoChunk chunk) {
        world.generator.createStructures(world.game.registries(), state, manager(), chunk, world.game.server().getStructureTemplateManager(),
            ResourceKey.create(Registries.DIMENSION, Identifier.parse(world.dimension))).join();
    }

    private ProtoChunk references(int x, int z) {
        if (original != null) {
            return original.references(x, z);
        }
        return references.computeIfAbsent(ChunkPos.pack(x, z), key -> {
            var chunk = world.emptyChunk(new ChunkPos(x, z));
            world.generator.createReferences(region, manager(), chunk);
            chunk.setPersistedStatus(ChunkStatus.STRUCTURE_REFERENCES);
            return chunk;
        });
    }

    String name(Structure structure) {
        return String.valueOf(registry.getKey(structure));
    }

    Structure named(String name) {
        return registry.getValue(Identifier.parse(name));
    }

    /** The place among all structures of the same step. */
    int indexOf(Structure structure) {
        return registry.stream().filter(other -> other.step() == structure.step()).toList().indexOf(structure);
    }

    boolean touches(ChunkPos chunk, Structure structure) {
        return !references(chunk.x(), chunk.z()).getReferencesForStructure(structure).isEmpty();
    }

    record Found(String structure, int[] chunk, List<int[]> touches) {}

    /** The starts around a chunk, each with the chunks that its pieces touch. */
    List<Found> around(ChunkPos middle, int radius) {
        return Decoration.around(middle, radius).stream()
            .flatMap(pos -> startsIn(starts(pos.x(), pos.z())).stream())
            .map(start -> new Found(name(start.getStructure()), numbers(start.getChunkPos()), touched(start))).toList();
    }

    private static List<int[]> touched(StructureStart start) {
        var chunks = new LinkedHashSet<ChunkPos>();
        for (var piece : start.getPieces()) {
            var box = piece.getBoundingBox();
            ChunkPos.rangeClosed(new ChunkPos(box.minX() >> 4, box.minZ() >> 4), new ChunkPos(box.maxX() >> 4, box.maxZ() >> 4))
                .forEach(chunks::add);
        }
        return chunks.stream().map(Structures::numbers).toList();
    }

    private static int[] numbers(ChunkPos pos) {
        return new int[] {pos.x(), pos.z()};
    }

    private List<StructureStart> startsIn(ProtoChunk chunk) {
        return chunk.getAllStarts().values().stream().filter(start -> !start.getPieces().isEmpty())
            .sorted(Comparator.comparing(start -> name(start.getStructure()))).toList();
    }

    List<String> startLines(ChunkPos pos) {
        var lines = new ArrayList<String>();
        for (var start : startsIn(starts(pos.x(), pos.z()))) {
            lines.add("start " + name(start.getStructure()) + " " + text(start.getBoundingBox()));
            for (var piece : start.getPieces()) {
                lines.add("piece " + BuiltInRegistries.STRUCTURE_PIECE.getKey(piece.getType()) + " " + text(piece.getBoundingBox())
                    + " " + origin(piece));
                if (piece instanceof PoolElementStructurePiece jigsaw) {
                    lines.add("ground " + jigsaw.getGroundLevelDelta() + " " + jigsaw.getElement().getProjection().getSerializedName());
                    for (var junction : jigsaw.getJunctions()) {
                        lines.add("junction " + junction.getSourceX() + " " + junction.getSourceGroundY() + " " + junction.getSourceZ());
                    }
                }
            }
        }
        return lines;
    }

    List<String> referenceLines(ChunkPos pos) {
        var lines = new ArrayList<String>();
        var byName = new TreeMap<String, List<ChunkPos>>();
        references(pos.x(), pos.z()).getAllReferences().forEach((structure, chunks) ->
            byName.put(name(structure), chunks.longStream().mapToObj(ChunkPos::unpack)
                .sorted(Comparator.comparingInt(ChunkPos::x).thenComparingInt(ChunkPos::z)).toList()));
        byName.forEach((name, chunks) -> chunks.forEach(chunk -> lines.add(name + " " + chunk.x() + " " + chunk.z())));
        return lines;
    }

    private static String text(BoundingBox box) {
        return box.minX() + " " + box.minY() + " " + box.minZ() + " " + box.maxX() + " " + box.maxY() + " " + box.maxZ();
    }

    private static String text(BlockPos pos) {
        return pos.getX() + " " + pos.getY() + " " + pos.getZ();
    }

    /** Template, place, rotation and mirror. */
    private static String origin(StructurePiece piece) {
        return switch (piece) {
            case PoolElementStructurePiece jigsaw -> template(jigsaw.getElement()) + " " + text(jigsaw.getPosition())
                + " " + jigsaw.getRotation().getSerializedName() + " -";
            case TemplateStructurePiece template -> {
                Identifier name = Hidden.call(TemplateStructurePiece.class, template, "makeTemplateLocation");
                yield name + " " + text(template.templatePosition()) + " " + template.placeSettings().getRotation().getSerializedName()
                    + " " + template.placeSettings().getMirror().getSerializedName();
            }
            default -> "- - - - " + (piece.getOrientation() == null ? "-" : piece.getOrientation().getSerializedName()) + " -";
        };
    }

    private static String template(StructurePoolElement element) {
        return switch (element) {
            case SinglePoolElement single -> single.getTemplateLocation().toString();
            case ListPoolElement list -> list.getElements().stream().map(Structures::template).collect(Collectors.joining("+"));
            case FeaturePoolElement feature -> "feature:" + Hidden.<Holder<?>>field(feature, "feature").getRegisteredName();
            default -> "empty";
        };
    }

    /** All chunks as far as structures know them. A real region needs a server, so this one skips the constructor. */
    private static final class Region extends WorldGenRegion {
        private Structures structures;

        private Region() {
            super(null, null, null, null);
        }

        static Region of(Structures structures) {
            var region = Hidden.withoutConstructor(Region.class);
            region.structures = structures;
            return region;
        }

        @Override
        public ChunkAccess getChunk(int x, int z) {
            return structures.starts(x, z);
        }

        @Override
        public ChunkAccess getChunk(int x, int z, ChunkStatus status, boolean required) {
            return status == ChunkStatus.STRUCTURE_REFERENCES ? structures.references(x, z) : structures.starts(x, z);
        }

        @Override
        public RegistryAccess registryAccess() {
            return structures.world.game.registries();
        }
    }
}
