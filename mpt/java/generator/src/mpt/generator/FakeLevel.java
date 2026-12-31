package mpt.generator;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Holder;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerChunkCache;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.Difficulty;
import net.minecraft.world.attribute.EnvironmentAttributeSystem;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.flag.FeatureFlagSet;
import net.minecraft.world.flag.FeatureFlags;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.StructureManager;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.border.WorldBorder;
import net.minecraft.world.level.chunk.ChunkGenerator;
import net.minecraft.world.level.dimension.DimensionType;
import net.minecraft.world.level.gamerules.GameRules;
import net.minecraft.world.level.levelgen.RandomState;
import net.minecraft.world.level.lighting.LevelLightEngine;
import net.minecraft.world.level.storage.LevelData;

/** What features ask a level for. A real one needs a server, so nothing calls the constructors here. */
final class FakeLevel extends ServerLevel {
    private World world;
    private Structures structures;
    private Chunks chunks;
    private LevelLightEngine light;
    private WorldBorder border;
    private AtomicInteger entities;
    private static final EnvironmentAttributeSystem ATTRIBUTES = EnvironmentAttributeSystem.builder().build();

    private FakeLevel() {
        super(null, null, null, null, null, null, List.of(), false);
    }

    static FakeLevel of(World world, Structures structures) {
        var level = Hidden.withoutConstructor(FakeLevel.class);
        level.world = world;
        level.structures = structures;
        level.chunks = Hidden.withoutConstructor(Chunks.class);
        level.chunks.world = world;
        level.light = new LevelLightEngine(new Dark(level), true, world.dimensionType.hasSkyLight());
        level.border = new WorldBorder();
        level.entities = new AtomicInteger();
        return level;
    }

    @Override
    public long getSeed() {
        return world.seed;
    }

    /** Some mobs look like the structure around them. */
    @Override
    public StructureManager structureManager() {
        return structures == null ? new NoStructures() : structures.manager();
    }

    @Override
    public ServerChunkCache getChunkSource() {
        return chunks;
    }

    @Override
    public MinecraftServer getServer() {
        return world.game.server();
    }

    @Override
    public RegistryAccess registryAccess() {
        return world.game.registries();
    }

    @Override
    public ResourceKey<Level> dimension() {
        return ResourceKey.create(Registries.DIMENSION, Identifier.parse(world.dimension));
    }

    @Override
    public DimensionType dimensionType() {
        return world.dimensionType;
    }

    @Override
    public LevelData getLevelData() {
        return new NewWorld();
    }

    @Override
    public int getMinY() {
        return world.minY();
    }

    @Override
    public int getHeight() {
        return world.height();
    }

    @Override
    public int getSeaLevel() {
        return world.generator.getSeaLevel();
    }

    @Override
    public FeatureFlagSet enabledFeatures() {
        return FeatureFlags.DEFAULT_FLAGS;
    }

    @Override
    public Difficulty getDifficulty() {
        return Difficulty.NORMAL;
    }

    /** Mobs look at the light, unlike features. */
    void lightWith(LevelLightEngine lit) {
        light = lit;
    }

    @Override
    public GameRules getGameRules() {
        return new GameRules(FeatureFlags.DEFAULT_FLAGS);
    }

    @Override
    public LevelLightEngine getLightEngine() {
        return light;
    }

    @Override
    public WorldBorder getWorldBorder() {
        return border;
    }

    @Override
    public Holder<Biome> getUncachedBiome(int x, int y, int z) {
        return world.noiseBiomes(x >> 2, z >> 2).getNoiseBiome(x, y, z);
    }

    /** Structures come with mobs. Nobody asks for these again. */
    @Override
    public int getNextEntityId() {
        return entities.incrementAndGet();
    }

    @Override
    public void playSound(Entity except, double x, double y, double z, SoundEvent sound, SoundSource source, float volume, float pitch) {
    }

    @Override
    public long getOverworldClockTime() {
        return 0;
    }

    @Override
    public float getMoonBrightness(BlockPos pos) {
        return 1;
    }

    @Override
    public EnvironmentAttributeSystem environmentAttributes() {
        return ATTRIBUTES;
    }

    @Override
    public void updatePOIOnBlockStateChange(BlockPos pos, BlockState before, BlockState after) {}

    private record NewWorld() implements LevelData {
        @Override
        public RespawnData getRespawnData() {
            return RespawnData.DEFAULT;
        }

        @Override
        public long getGameTime() {
            return 0;
        }

        @Override
        public boolean isHardcore() {
            return false;
        }

        @Override
        public Difficulty getDifficulty() {
            return Difficulty.NORMAL;
        }

        @Override
        public boolean isDifficultyLocked() {
            return false;
        }
    }

    private static final class Chunks extends ServerChunkCache {
        private World world;

        private Chunks() {
            super(null, null, null, null, null, null, 0, 0, false, null);
        }

        @Override
        public RandomState randomState() {
            return world.random;
        }

        @Override
        public ChunkGenerator getGenerator() {
            return world.generator;
        }
    }
}
