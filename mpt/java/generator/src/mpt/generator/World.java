package mpt.generator;

import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.core.HolderGetter;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.ResourceKey;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.biome.BiomeSource;
import net.minecraft.world.level.biome.NoiseBiomeChunk;
import net.minecraft.world.level.chunk.PalettedContainerFactory;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.UpgradeData;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.dimension.DimensionType;
import net.minecraft.world.level.dimension.LevelStem;
import net.minecraft.world.level.levelgen.NoiseBasedChunkGenerator;
import net.minecraft.world.level.levelgen.NoiseGeneratorSettings;
import net.minecraft.world.level.levelgen.RandomState;
import net.minecraft.world.level.levelgen.blending.Blender;

/** One dimension with one seed. */
final class World {
    final Game game;
    final String dimension;
    final long seed;
    final DimensionType dimensionType;
    final NoiseBasedChunkGenerator generator;
    final RandomState random;
    final LevelHeightAccessor heights;
    /** Null without structures. */
    final Structures structures;

    private final PalettedContainerFactory containers;
    private final Map<Long, NoiseBiomeChunk> noiseBiomes = new ConcurrentHashMap<>();
    private final Map<Long, ProtoChunk> carverChunks = new ConcurrentHashMap<>();

    World(Game game, String dimension, String preset, long seed, Set<String> structureSets) throws InvalidRequest {
        this.game = game;
        this.dimension = dimension;
        this.seed = seed;
        var stem = stem(game, dimension, preset);
        if (!(stem.generator() instanceof NoiseBasedChunkGenerator noise)) {
            throw InvalidRequest.invalid(dimension + " is not made from noise");
        }
        generator = noise;
        dimensionType = stem.type().value();
        heights = LevelHeightAccessor.create(dimensionType.minY(), dimensionType.height());
        random = RandomState.createForGenerator(game.lookups().lookupOrThrow(Registries.NOISE), seed, generator, heights);
        containers = PalettedContainerFactory.create(game.world());
        structures = structureSets.isEmpty() ? null : new Structures(this, structureSets);
    }

    /** A dimension from a data pack goes before one of the preset, as in a new world. */
    private static LevelStem stem(Game game, String dimension, String preset) throws InvalidRequest {
        var key = ResourceKey.create(Registries.LEVEL_STEM, Identifier.parse(dimension));
        HolderGetter<LevelStem> own = game.dimensions().lookupOrThrow(Registries.LEVEL_STEM);
        var found = own.get(key);
        if (found.isPresent()) {
            return found.get().value();
        }
        var world = game.lookups().lookupOrThrow(Registries.WORLD_PRESET).get(ResourceKey.create(Registries.WORLD_PRESET, Identifier.parse(preset)));
        return world.flatMap(it -> Optional.ofNullable(it.value().createWorldDimensions().dimensions().get(key)))
            .orElseThrow(() -> InvalidRequest.invalid("there is no dimension " + dimension + " in the preset " + preset));
    }

    int minY() {
        return heights.getMinY();
    }

    int height() {
        return heights.getHeight();
    }

    NoiseGeneratorSettings settings() {
        return generator.generatorSettings().value();
    }

    BiomeSource biomeSource() {
        return generator.getBiomeSource();
    }

    /** Makes room for other chunks. */
    void forget() {
        noiseBiomes.clear();
        carverChunks.clear();
        random.garbageCollect();
        if (structures != null) {
            structures.forget();
        }
    }

    NoiseBiomeChunk noiseBiomes(int x, int z) {
        return noiseBiomes.computeIfAbsent(ChunkPos.pack(x, z), key -> {
            BiomeSearch.startAfresh(biomeSource());
            var chunk = emptyChunk(new ChunkPos(x, z));
            generator.createNoiseBiomes(random, Blender.empty(), chunk, containers).join();
            return chunk.getNoiseBiomeChunk();
        });
    }

    ProtoChunk withBiomes(ChunkPos pos) {
        for (var x = -1; x <= 1; x++) {
            for (var z = -1; z <= 1; z++) {
                noiseBiomes(pos.x() + x, pos.z() + z);
            }
        }
        var chunk = emptyChunk(pos);
        generator.createBiomes((x, y, z) -> noiseBiomes(x >> 2, z >> 2).getNoiseBiome(x, y, z), random, chunk).join();
        chunk.setPersistedStatus(ChunkStatus.BIOMES);
        return chunk;
    }

    ProtoChunk carverChunk(int x, int z) {
        return carverChunks.computeIfAbsent(ChunkPos.pack(x, z), key -> emptyChunk(new ChunkPos(x, z)));
    }

    ProtoChunk emptyChunk(ChunkPos pos) {
        return new ProtoChunk(pos, UpgradeData.EMPTY, heights, containers, null);
    }
}
