package mpt.generator;

import java.util.Arrays;
import java.util.Collection;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Predicate;
import java.util.function.Supplier;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.Holder;
import net.minecraft.server.level.WorldGenRegion;
import net.minecraft.util.context.ContextMap;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.StructureManager;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.NoiseBiomeResolver;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.CarvingMask;
import net.minecraft.world.level.chunk.ChunkAccess;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.levelgen.Aquifer;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.levelgen.NoiseChunk;
import net.minecraft.world.level.levelgen.NoiseColumn;
import net.minecraft.world.level.levelgen.RandomState;
import net.minecraft.world.level.levelgen.VerticalAnchor;
import net.minecraft.world.level.levelgen.blending.Blender;
import net.minecraft.world.level.levelgen.densityfunction.DensityBuffer;
import net.minecraft.world.level.levelgen.densityfunction.DensityVolume;
import net.minecraft.world.level.levelgen.densityfunction.SamplerContext;

/** The layers of one chunk. Each is made when somebody asks for it. */
final class ChunkLayers {
    private static final int AIR = 0;
    private static final int SOLID = 1;
    private static final int WATER = 2;
    private static final int LAVA = 3;
    private static final int UPDATED_FLUID = 8;
    private static final Heightmap.Types[] HEIGHTMAPS = {
        Heightmap.Types.WORLD_SURFACE, Heightmap.Types.OCEAN_FLOOR,
        Heightmap.Types.MOTION_BLOCKING, Heightmap.Types.MOTION_BLOCKING_NO_LEAVES};

    private final World world;
    private final ChunkPos pos;
    private final Map<Layer, Values> made = new EnumMap<>(Layer.class);
    private ProtoChunk chunk;
    private boolean hasTerrain;
    private Decoration finished;

    ChunkLayers(World world, ChunkPos pos) {
        this.world = world;
        this.pos = pos;
    }

    List<String> hashes(List<Layer> layers) {
        return layers.stream().map(layer -> get(layer).hash()).toList();
    }

    Values get(Layer layer) {
        var known = made.get(layer);
        if (known == null) {
            known = switch (layer) {
                case STARTS -> new Lines(world.structures == null ? List.of() : world.structures.startLines(pos));
                case REFERENCES -> new Lines(world.structures == null ? List.of() : world.structures.referenceLines(pos));
                case NOISE_BIOMES -> noiseBiomes();
                case BIOMES -> biomes();
                case DENSITY -> density();
                case SUBSTANCES -> substances();
                case CARVING_MASK -> carvingMask();
                case TERRAIN -> terrain();
                case FLUID_UPDATES -> fluidUpdates();
                case HEIGHTMAPS -> heightmaps();
                case FEATURES -> finished().blocks();
                case LIGHT -> finished().light();
                case BLOCK_ENTITIES -> new Lines(finished().blockEntities());
                case UPDATES -> new Lines(finished().updates());
                case STRUCTURE_MOBS -> new Lines(finished().structureMobs());
                case MOBS -> new Lines(finished().mobs());
            };
            made.put(layer, known);
        }
        return known;
    }

    private Box box(Layer layer) {
        return (Box) get(layer);
    }

    /** Everything up to the terrain, without reading it. */
    ProtoChunk build() {
        if (hasTerrain) {
            return chunk;
        }
        var chunk = withBiomes();
        world.generator.buildTerrain(chunk, Blender.empty(), world.random, structures(), CarverRegion.of(world),
            chunk.collectBiomesInPalette(new HashSet<>())).join();
        Heightmap.primeHeightmaps(chunk, ChunkStatus.FINAL_HEIGHTMAPS);
        // Features also ask for the ground as it was without them.
        Heightmap.copyHeightmap(chunk, Heightmap.Types.WORLD_SURFACE, Heightmap.Types.WORLD_SURFACE_WG);
        Heightmap.copyHeightmap(chunk, Heightmap.Types.OCEAN_FLOOR, Heightmap.Types.OCEAN_FLOOR_WG);
        hasTerrain = true;
        return chunk;
    }

    private ProtoChunk withBiomes() {
        if (chunk == null) {
            chunk = world.withBiomes(pos);
        }
        return chunk;
    }

    private Box noiseBiomes() {
        var biomes = world.noiseBiomes(pos.x(), pos.z());
        return Box.ofNames(corner(world.minY()), new int[] {4, world.height() / 4, 4}, 4,
            (x, y, z) -> biomes.getNoiseBiome(pos.x() * 4 + x, (world.minY() >> 2) + y, pos.z() * 4 + z), Holder::getRegisteredName);
    }

    private Box biomes() {
        var chunk = withBiomes();
        return Box.ofNames(corner(world.minY()), whole(world.height()), 1,
            (x, y, z) -> chunk.getBiome(pos.getBlockX(x), world.minY() + y, pos.getBlockZ(z)), Holder::getRegisteredName);
    }

    private Box density() {
        var volume = noiseVolume();
        var values = DensityBuffer.createUnpooled(volume.size());
        var context = SamplerContext.builder().setUserFields(fields(volume)).enableCaches().build();
        world.random.getSampler(world.settings().noiseRouter().finalDensity()).sampleVolume(context, values, volume);
        return Box.ofNumbers(corner(volume.minBlockY()), whole(volume.sizeY()), Float.BYTES,
            (x, y, z) -> Float.floatToIntBits(values.get(volume.indexUnchecked(x, y, z))));
    }

    /** What the noise says, before the surface and the carving. */
    private Box substances() {
        var settings = world.settings();
        Supplier<Aquifer.FluidPicker> fluids = Hidden.field(world.generator, "globalFluidPicker");
        var volume = noiseVolume();
        try (var noise = new NoiseChunk(world.random, volume, fields(volume), settings.noiseRouter().finalDensity(),
                settings.aquifers().orElse(null), fluids.get())) {
            var values = new int[volume.size()];
            for (var x = 0; x < volume.sizeX(); x++) {
                for (var z = 0; z < volume.sizeZ(); z++) {
                    var column = noise.prepareColumn(x, z);
                    for (var y = 0; y < volume.sizeY(); y++) {
                        values[volume.indexUnchecked(x, y, z)] = substance(column, y);
                    }
                }
            }
            return Box.ofNumbers(corner(volume.minBlockY()), whole(volume.sizeY()), Byte.BYTES,
                (x, y, z) -> values[volume.indexUnchecked(x, y, z)]);
        }
    }

    private static int substance(NoiseColumn column, int y) {
        var state = column.getBlockForIndex(y);
        var substance = state == NoiseColumn.AIR ? AIR : state == NoiseColumn.SOLID ? SOLID : name(state).startsWith("minecraft:water") ? WATER : LAVA;
        return column.scheduleFluidUpdateForIndex(y) ? substance | UPDATED_FLUID : substance;
    }

    private Box carvingMask() {
        // Carving changes the chunk that it is asked for, so this one is not used for anything else.
        var chunk = world.withBiomes(pos);
        var biomes = world.biomeSource().createResolver(world.random.createClimateSampler(SamplerContext.EMPTY_UNCACHED));
        CarvingMask mask = Hidden.call(world.generator, "generateCarvingMask",
            new Class<?>[] {ChunkAccess.class, Blender.class, RandomState.class, WorldGenRegion.class, NoiseBiomeResolver.class,
                LevelHeightAccessor.class, VerticalAnchor.Context.class},
            chunk, Blender.empty(), world.random, CarverRegion.of(world), biomes, world.heights, world.random.verticalAnchors());
        return Box.ofNumbers(corner(world.minY()), whole(world.height()), Byte.BYTES, (x, y, z) -> {
            var column = mask == null ? null : mask.getColumn(x, z);
            return column != null && column.isCarved(world.minY() + y) ? 1 : 0;
        });
    }

    private Box terrain() {
        var chunk = build();
        return Box.ofNames(corner(world.minY()), whole(world.height()), 1, (x, y, z) ->
            chunk.getSection(y >> 4).getBlockState(x, y & 15, z), ChunkLayers::name);
    }

    /** How often each block is marked, because a fluid beside it has to flow when the chunk is ready. */
    private Box fluidUpdates() {
        var marks = new int[world.height()][256];
        var sections = build().getPostProcessing();
        for (var section = 0; section < sections.length; section++) {
            if (sections[section] != null) {
                for (var mark : sections[section]) {
                    marks[section * 16 + (mark >> 4 & 15)][(mark & 15) << 4 | mark >> 8 & 15]++;
                }
            }
        }
        return Box.ofNumbers(corner(world.minY()), whole(world.height()), Byte.BYTES, (x, y, z) -> marks[y][x << 4 | z]);
    }

    /** Here y is the place in `HEIGHTMAPS`. */
    private Box heightmaps() {
        var chunk = build();
        return Box.ofNumbers(corner(0), whole(HEIGHTMAPS.length), Integer.BYTES, (x, y, z) -> chunk.getHeight(HEIGHTMAPS[y], x, z));
    }

    private Decoration finished() {
        if (finished == null) {
            finished = decoration();
            finished.run(() -> {});
        }
        return finished;
    }

    /** The blocks after so many features. */
    Box features(int count) {
        var decoration = decoration();
        if (count == 0) {
            return decoration.blocks();
        }
        var placed = new AtomicInteger();
        var blocks = new AtomicReference<Box>();
        decoration.run(() -> {
            if (placed.incrementAndGet() == count) {
                blocks.set(decoration.blocks());
            }
        });
        return blocks.get() == null ? decoration.blocks() : blocks.get();
    }

    List<Changes.Change> changes() {
        return new Changes(world, decoration()).all();
    }

    private Decoration decoration() {
        return new Decoration(world, pos);
    }

    /** What is special about this chunk, to choose chunks that differ from each other. */
    Collection<String> traits() {
        var traits = new TreeSet<String>();
        var noise = box(Layer.NOISE_BIOMES).names();
        noise.forEach(biome -> traits.add("biome " + biome));
        traits.add("biomes " + noise.size());
        box(Layer.TERRAIN).names().forEach(block -> traits.add("block " + block));
        var substances = box(Layer.SUBSTANCES).values();
        traits.add("water " + scale(count(substances, value -> value == WATER)));
        traits.add("lava " + scale(count(substances, value -> value == LAVA)));
        traits.add("fluid updates " + scale(count(box(Layer.FLUID_UPDATES).values(), value -> value > 0)));
        traits.add("carved " + scale(count(box(Layer.CARVING_MASK).values(), value -> value > 0)));
        var heights = Arrays.stream(box(Layer.HEIGHTMAPS).values()).summaryStatistics();
        traits.add("highest " + (heights.getMax() >> 4));
        traits.add("lowest " + (heights.getMin() >> 4));
        traits.add("steep " + (heights.getMax() - heights.getMin() >> 4));
        return traits;
    }

    private static long count(int[] values, Predicate<Integer> matches) {
        return Arrays.stream(values).boxed().filter(matches).count();
    }

    /** Doubling the number adds one. */
    private static int scale(long number) {
        return Long.SIZE - Long.numberOfLeadingZeros(number);
    }

    private DensityVolume noiseVolume() {
        var noise = world.settings().noiseSettings();
        return new DensityVolume(16, noise.height(), 16, pos.getMinBlockX(), noise.minY(), pos.getMinBlockZ());
    }

    /** Structures change the density around them. */
    private ContextMap fields(DensityVolume volume) {
        return Hidden.call(world.generator, "chunkSamplerFields",
            new Class<?>[] {ChunkAccess.class, Blender.class, StructureManager.class, DensityVolume.class},
            withBiomes(), Blender.empty(), structures(), volume);
    }

    private StructureManager structures() {
        return world.structures == null ? new NoStructures() : world.structures.manager();
    }

    private int[] corner(int y) {
        return new int[] {pos.getMinBlockX(), y, pos.getMinBlockZ()};
    }

    private static int[] whole(int height) {
        return new int[] {16, height, 16};
    }

    static String name(BlockState state) {
        return BlockStateParser.serialize(state);
    }
}
