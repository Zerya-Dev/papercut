package mpt.driver;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.mojang.brigadier.StringReader;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalLong;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.LockSupport;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import mpt.driver.mixin.ChunkMapAccessor;
import mpt.driver.mixin.PlayerListAccessor;
import mpt.driver.mixin.RaidsAccessor;
import mpt.driver.mixin.RedstoneTorchBlockAccessor;
import mpt.driver.mixin.ServerGamePacketListenerImplAccessor;
import net.minecraft.commands.CommandSource;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Holder;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ChunkHolder;
import net.minecraft.server.level.ChunkTrackingView;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.level.ThreadedLevelLightEngine;
import net.minecraft.server.permissions.LevelBasedPermissionSet;
import net.minecraft.server.permissions.PermissionLevel;
import net.minecraft.server.players.NameAndId;
import net.minecraft.server.players.PlayerList;
import net.minecraft.world.Difficulty;
import net.minecraft.world.clock.WorldClocks;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.border.WorldBorder;
import net.minecraft.world.level.chunk.ImposterProtoChunk;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.Biomes;
import net.minecraft.world.level.chunk.LevelChunkSection;
import net.minecraft.world.level.gamerules.GameRule;
import net.minecraft.world.level.gamerules.GameRules;
import net.minecraft.world.level.levelgen.WorldGenSettings;
import net.minecraft.world.level.levelgen.structure.BoundingBox;
import net.minecraft.world.level.storage.LevelData;
import net.minecraft.world.level.storage.LevelResource;

public final class World {
    private static final int QUIETLY = Block.UPDATE_CLIENTS | Block.UPDATE_SKIP_ALL_SIDEEFFECTS;
    private static final int NOON = 6000;
    private static final long SETTLE_TIMEOUT_NANOS = TimeUnit.SECONDS.toNanos(30);

    // Entity ids decide on which ticks a mob thinks, so every reset starts them at the same remainder.
    private static final int ENTITY_ID_STEP = 1024;

    static final boolean RESTARTED = "1".equals(System.getenv("MPT_RESTARTED"));

    private static boolean resetting;

    private final MinecraftServer server;
    private final ServerLevel overworld;
    private final LevelData.RespawnData worldSpawn;
    private final Map<ServerPlayer, Views> settledViews = new IdentityHashMap<>();

    /** What the player sees, and what vanilla loads. A piston moves only the first one over a chunk border, until the player moves. */
    private record Views(ServerLevel level, ChunkTrackingView seen, ChunkTrackingView loaded) {}

    public static boolean isResetting() {
        return resetting;
    }

    World(MinecraftServer server) {
        this.server = server;
        this.overworld = server.overworld();
        this.worldSpawn = server.getRespawnData();
        if (!RESTARTED) {
            resetRules();
        }
        neverSave();
        // The End would start its fight around every player who comes, with a dragon and a portal of its own.
        server.getAllLevels().forEach(level -> level.setDragonFight(null));
    }

    private ServerLevel level(JsonObject params) throws RequestError {
        if (!params.has("dimension")) {
            return overworld;
        }
        Identifier name = Identifier.parse(params.get("dimension").getAsString());
        ServerLevel level = server.getLevel(ResourceKey.create(Registries.DIMENSION, name));
        if (level == null) {
            throw RequestError.invalid("there is no dimension " + name);
        }
        return level;
    }

    /** Chunks that nobody is near unload, and without saving they come back as they were made. */
    void keepUnloaded() {
        server.getAllLevels().forEach(level -> level.noSave = false);
    }

    Object block(JsonObject params) throws RequestError {
        return Map.of("state", describe(level(params).getBlockState(position(params.getAsJsonArray("pos")))));
    }

    // ---- scene

    void place(JsonObject params) throws RequestError {
        ServerLevel level = level(params);
        Map<BlockPos, BlockState> blocks = new LinkedHashMap<>();
        for (JsonElement element : params.getAsJsonArray("blocks")) {
            JsonObject block = element.getAsJsonObject();
            BlockPos pos = position(block.getAsJsonArray("pos"));
            if (!level.isInWorldBounds(pos)) {
                throw RequestError.invalid(pos.toShortString() + " is outside the world");
            }
            blocks.put(pos, parseState(block.get("state").getAsString()));
        }
        blocks.forEach((pos, state) -> {
            level.setBlock(pos, state, QUIETLY);
            level.getChunkSource().blockChanged(pos);
        });
        settle();
    }

    private BlockState parseState(String text) throws RequestError {
        try {
            var reader = new StringReader(text);
            var blocks = server.registryAccess().lookupOrThrow(Registries.BLOCK);
            BlockState state = BlockStateParser.parseForBlock(blocks, reader, false).blockState();
            if (reader.canRead()) {
                throw RequestError.invalid("cannot read the block state " + text);
            }
            return state;
        } catch (CommandSyntaxException e) {
            throw RequestError.invalid(text + ": " + e.getMessage());
        }
    }

    private static BlockPos position(JsonArray pos) {
        return new BlockPos(pos.get(0).getAsInt(), pos.get(1).getAsInt(), pos.get(2).getAsInt());
    }

    // ---- during a test

    void spawn(JsonObject params) throws RequestError {
        JsonArray at = params.getAsJsonArray("pos");
        String data = params.has("data") ? params.get("data").getAsString() : "{}";
        ServerLevel level = level(params);
        Set<Entity> before = Set.copyOf(Mobs.in(level));
        String dimension = level.dimension().identifier().toString();
        run("execute in %s run summon %s %s %s %s %s".formatted(dimension, params.get("type").getAsString(), exact(at.get(0)), exact(at.get(1)), exact(at.get(2)), data));
        if (params.has("seed")) {
            Mobs.seed(level, before, Driver.parseSeed(params));
        }
    }

    /** To a command a whole number without a point means the middle of the block. */
    private static String exact(JsonElement number) {
        return BigDecimal.valueOf(number.getAsDouble()).toPlainString();
    }

    Object entities(JsonObject params) throws RequestError {
        return Mobs.describe(level(params));
    }

    Object random(JsonObject params) throws RequestError {
        if (params.has("seed")) {
            overworld.getRandom().setSeed(Driver.parseSeed(params));
        }
        return Map.of("random", Mobs.state(overworld.getRandom()));
    }

    /** As {@code /op} and {@code /deop} do it, with a level of the test's choice. */
    void rights(JsonObject params) {
        NameAndId player = NameAndId.createOffline(params.get("player").getAsString());
        int level = params.get("level").getAsInt();
        LevelBasedPermissionSet set = LevelBasedPermissionSet.forLevel(PermissionLevel.byId(level));
        ((ServerInternals) server).mpt$rights().put(player.id(), set);
        // Only those on the list of operators hear what other operators do.
        ServerPlayer online = server.getPlayerList().getPlayer(player.id());
        if (level > 0) {
            server.getPlayerList().op(player, Optional.of(set), Optional.empty());
        } else if (server.getPlayerList().isOp(player)) {
            server.getPlayerList().deop(player);
        } else if (online != null) {
            // Taking someone off the list who is not on it says nothing.
            server.getPlayerList().sendPlayerPermissionLevel(online);
        }
    }

    private void resetRights() {
        PlayerList list = server.getPlayerList();
        for (String name : list.getOps().getUserList()) {
            list.deop(NameAndId.createOffline(name));
        }
        ((ServerInternals) server).mpt$rights().clear();
    }

    Object spawnInChunk(JsonObject params) throws RequestError {
        return Spawning.inChunk(overworld, params);
    }

    void give(JsonObject params) throws RequestError {
        run("item replace entity %s %s with %s %s".formatted(params.get("player").getAsString(), params.get("slot").getAsString(),
            params.get("item").getAsString(), params.get("count")));
    }

    private void run(String command) throws RequestError {
        List<String> problems = new ArrayList<>();
        var source = new CommandSource() {
            @Override
            public void sendSystemMessage(Component message) {
                problems.add(message.getString());
            }

            @Override
            public boolean acceptsSuccess() {
                return false;
            }

            @Override
            public boolean acceptsFailure() {
                return true;
            }

            @Override
            public boolean shouldInformAdmins() {
                return false;
            }
        };
        server.getCommands().performPrefixedCommand(server.createCommandSourceStack().withSource(source), command);
        if (!problems.isEmpty()) {
            throw RequestError.invalid(String.join(" ", problems));
        }
    }

    // ---- extension vanilla:blocks

    /** Every block that is not air, as the server knows it, and the positions it has not told the players about yet. */
    Object blocks(JsonObject params) {
        List<Object> blocks = new ArrayList<>();
        List<Object> unsent = new ArrayList<>();
        BlockPos from = position(params.getAsJsonArray("from"));
        BlockPos to = position(params.getAsJsonArray("to"));
        for (BlockPos pos : BlockPos.betweenClosed(from, to)) {
            int[] at = {pos.getX(), pos.getY(), pos.getZ()};
            BlockState state = overworld.getBlockState(pos);
            if (!state.isAir()) {
                blocks.add(Map.of("pos", at, "state", describe(state)));
            }
            if (ChunkCache.of(overworld).mpt$isUnsent(pos)) {
                unsent.add(at);
            }
        }
        return Map.of("blocks", blocks, "unsent", unsent);
    }

    private static String describe(BlockState state) {
        String name = BuiltInRegistries.BLOCK.getKey(state.getBlock()).toShortString();
        String properties = state.getProperties().stream()
            .map(property -> property.getName() + "=" + valueName(state, property))
            .sorted()
            .collect(Collectors.joining(","));
        return properties.isEmpty() ? name : name + "[" + properties + "]";
    }

    private static <T extends Comparable<T>> String valueName(
        BlockState state, Property<T> property) {
        return property.getName(state.getValue(property));
    }

    // ---- background work

    /** Waits until chunks, light and their results on the server thread are done. */
    void settle() {
        for (ServerPlayer player : server.getPlayerList().getPlayers()) {
            var loaded = ChunkTrackingView.of(player.getLastSectionPos().chunk(), server.getPlayerList().getViewDistance());
            var views = new Views(player.level(), player.getChunkTrackingView(), loaded);
            if (!views.equals(settledViews.get(player))) {
                loadChunks(player.level(), views);
                settledViews.put(player, views);
            }
        }
        settledViews.keySet().removeIf(Entity::isRemoved);
        for (ServerLevel level : server.getAllLevels()) {
            finishLight(level);
        }
    }

    private void loadChunks(ServerLevel level, Views views) {
        List<ChunkPos> missing = new ArrayList<>();
        views.seen().forEach(pos -> {
            if (views.loaded().contains(pos)) {
                missing.add(pos);
            }
        });
        waitFor(level, "chunks", () -> {
            missing.removeIf(pos -> level.getChunkSource().chunkMap.getChunkToSend(pos.pack()) != null);
            return missing.isEmpty();
        });
    }

    private void finishLight(ServerLevel level) {
        ThreadedLevelLightEngine light = level.getChunkSource().getLightEngine();
        long[] changed = ((LightWork) light).mpt$takeChangedChunks();
        if (changed.length == 0) {
            return;
        }
        var pending = new CompletableFuture<?>[changed.length];
        for (int i = 0; i < changed.length; i++) {
            pending[i] = light.waitForPendingTasks(ChunkPos.getX(changed[i]), ChunkPos.getZ(changed[i]));
        }
        var done = CompletableFuture.allOf(pending);
        done.whenComplete((r, e) -> LockSupport.unpark(server.getRunningThread()));
        waitFor(level, "light", done::isDone);
    }

    private void waitFor(ServerLevel level, String what, BooleanSupplier done) {
        long deadline = System.nanoTime() + SETTLE_TIMEOUT_NANOS;
        while (true) {
            boolean ready = done.getAsBoolean();
            boolean worked = false;
            while (level.getChunkSource().pollTask()) {
                worked = true;
            }
            if (ready) {
                return;
            }
            if (!worked) {
                LockSupport.parkNanos(this, 50_000);
            }
            if (System.nanoTime() > deadline) {
                throw new IllegalStateException("waited too long for " + what);
            }
        }
    }

    // ---- reset

    void reset() throws RequestError {
        for (ServerLevel level : server.getAllLevels()) {
            if (level != overworld && !chunks(level).isEmpty()) {
                throw RequestError.unsupported(
                    "a test changed " + level.dimension().identifier() + ", which only a new server can restore");
            }
        }
        Mobs.forgetBirths();
        server.getPlayerList().getPlayers().forEach(ServerPlayer::doCloseContainer);
        resetRights();
        resetRules();
        // The dead are told nothing, so they would not learn that the blocks go away.
        if (server.getPlayerList().getPlayers().stream().anyMatch(Entity::isRemoved)) {
            resetPlayers();
            sendChunks();
        }
        emptyOverworld();
        resetServerData();
        if (!server.getRespawnData().equals(worldSpawn)) {
            server.setRespawnData(worldSpawn);
        }
        resetPlayers();
        sendChunks();
    }

    private void sendChunks() {
        settle();
        for (ServerPlayer player : server.getPlayerList().getPlayers()) {
            player.connection.chunkSender.sendNextChunks(player);
        }
    }

    private void resetRules() {
        GameRules wanted = MinecraftServer.DEFAULT_GAME_RULES.get();
        wanted.set(GameRules.ADVANCE_TIME, false, null);
        wanted.set(GameRules.ADVANCE_WEATHER, false, null);
        wanted.set(GameRules.SPAWN_MOBS, false, null);
        wanted.set(GameRules.BLOCK_DROPS, false, null);
        wanted.set(GameRules.RANDOM_TICK_SPEED, 0, null);
        wanted.set(GameRules.SHOW_ADVANCEMENT_MESSAGES, false, null);
        GameRules current = server.getGameRules();
        current.availableRules().forEach(rule -> copyRule(wanted, current, rule));

        server.setDifficulty(Difficulty.EASY, true);
        server.setDefaultGameType(GameType.CREATIVE);
        server.tickRateManager().setFrozen(false);
        server.tickRateManager().setTickRate(20);
        neverSave();
    }

    /** Until the server stops or a test uses `/save-on`. */
    private void neverSave() {
        for (ServerLevel level : server.getAllLevels()) {
            level.noSave = true;
        }
    }

    /** Vanilla would save the seed that the world was made with, not the one of the last reset. */
    void keepSeed(long seed) {
        WorldGenSettings made = server.getWorldGenSettings();
        var settings = new WorldGenSettings(made.options().withSeed(OptionalLong.of(seed)), made.dimensions());
        server.getDataStorage().set(WorldGenSettings.TYPE, settings);
    }

    private <T> void copyRule(GameRules from, GameRules to, GameRule<T> rule) {
        T value = from.get(rule);
        if (!value.equals(to.get(rule))) {
            to.set(rule, value, server);
        }
    }

    private static List<LevelChunk> chunks(ServerLevel level) {
        List<LevelChunk> chunks = new ArrayList<>();
        for (ChunkHolder holder : ((ChunkMapAccessor) level.getChunkSource().chunkMap).mpt$chunks().values()) {
            switch (holder.getLatestChunk()) {
                case LevelChunk chunk -> chunks.add(chunk);
                case ImposterProtoChunk imposter -> chunks.add(imposter.getWrapped());
                case null, default -> {}
            }
        }
        return chunks;
    }

    private void emptyOverworld() {
        discardEntities();
        chunks(overworld).forEach(this::emptyChunk);
        TouchedBlocks.takeAll(overworld.getChunkSource()::blockChanged);
        discardEntities();
        for (long pos : overworld.getForceLoadedChunks().toLongArray()) {
            overworld.setChunkForced(ChunkPos.getX(pos), ChunkPos.getZ(pos), false);
        }
        LevelInternals.of(overworld).mpt$forgetBlockEvents();
        var raids = (RaidsAccessor) overworld.getRaids();
        raids.mpt$raids().clear();
        raids.mpt$setNextId(1);
        raids.mpt$setTick(0);
        RedstoneTorchBlockAccessor.mpt$recentToggles().remove(overworld);
        resetBorder(overworld.getWorldBorder());
        StoredChunks.wipe();
        settle();
        ChunkCache.of(overworld).mpt$sendChanges();
    }

    private void discardEntities() {
        List<Entity> entities = new ArrayList<>();
        overworld.getAllEntities().forEach(entities::add);
        for (Entity entity : entities) {
            if (!(entity instanceof ServerPlayer)) {
                entity.discard();
            }
        }
    }

    private void emptyChunk(LevelChunk chunk) {
        ChunkPos at = chunk.getPos();
        LevelChunkSection[] sections = chunk.getSections();
        for (int i = 0; i < sections.length; i++) {
            if (sections[i].hasOnlyAir()) {
                continue;
            }
            int minY = chunk.getSectionYFromSectionIndex(i) << 4;
            for (BlockPos pos : BlockPos.betweenClosed(
                at.getMinBlockX(), minY, at.getMinBlockZ(), at.getMaxBlockX(), minY + 15, at.getMaxBlockZ())) {
                if (chunk.getBlockState(pos) != Blocks.AIR.defaultBlockState()) {
                    overworld.setBlock(pos.immutable(), Blocks.AIR.defaultBlockState(), QUIETLY);
                }
            }
        }
        var box = new BoundingBox(
            at.getMinBlockX(), overworld.getMinY(), at.getMinBlockZ(), at.getMaxBlockX(), overworld.getMaxY(), at.getMaxBlockZ());
        overworld.getBlockTicks().clearArea(box);
        overworld.getFluidTicks().clearArea(box);
        chunk.setInhabitedTime(0);
        if (!chunk.collectBiomesInPalette(new HashSet<>()).stream().allMatch(biome -> biome.is(Biomes.PLAINS))) {
            Holder<Biome> plains = overworld.registryAccess().lookupOrThrow(Registries.BIOME).getOrThrow(Biomes.PLAINS);
            chunk.fillBiomes((x, y, z) -> plains);
        }
    }

    private static void resetBorder(WorldBorder border) {
        var fresh = new WorldBorder();
        if (border.getSize() != fresh.getSize() || border.getLerpTime() != 0) {
            border.setSize(fresh.getSize());
        }
        if (border.getCenterX() != 0 || border.getCenterZ() != 0) {
            border.setCenter(0, 0);
        }
        border.setDamagePerBlock(fresh.getDamagePerBlock());
        border.setSafeZone(fresh.getSafeZone());
        border.setWarningTime(fresh.getWarningTime());
        border.setWarningBlocks(fresh.getWarningBlocks());
    }

    private void resetServerData() {
        server.getWorldData().overworldData().setGameTime(0);
        ((ServerInternals) server).mpt$setTickCount(0);
        var clocks = server.clockManager();
        server.registryAccess().lookupOrThrow(Registries.WORLD_CLOCK).listElements().forEach(clock -> {
            clocks.setPaused(clock, false);
            clocks.setRate(clock, 1);
            clocks.setTotalTicks(clock, clock.key().equals(WorldClocks.OVERWORLD) ? NOON : 0);
        });
        var weather = server.getWeatherData();
        weather.setClearWeatherTime(0);
        weather.setRainTime(0);
        weather.setThunderTime(0);
        weather.setRaining(false);
        weather.setThundering(false);
        overworld.setRainLevel(0);
        overworld.setThunderLevel(0);

        server.getRandomSequences().clear();
        server.getRandomSequences().setSeedDefaults(0, true, true);

        var scoreboard = server.getScoreboard();
        List.copyOf(scoreboard.getObjectives()).forEach(scoreboard::removeObjective);
        List.copyOf(scoreboard.getPlayerTeams()).forEach(scoreboard::removePlayerTeam);
        for (var bar : List.copyOf(server.getCustomBossEvents().getEvents())) {
            bar.removeAllPlayers();
            server.getCustomBossEvents().remove(bar);
        }
        var storage = server.getCommandStorage();
        storage.keys().toList().forEach(key -> storage.set(key, new CompoundTag()));
        List.copyOf(server.getStopwatches().ids()).forEach(server.getStopwatches()::remove);
        List.copyOf(server.getScheduledEvents().getEventsIds()).forEach(server.getScheduledEvents()::remove);
    }

    /** A respawn gives every player a new entity, so nothing hidden in the old one survives. */
    private void resetPlayers() {
        PlayerList list = server.getPlayerList();
        var saved = (PlayerListAccessor) list;
        saved.mpt$stats().clear();
        saved.mpt$advancements().values().forEach(advancements -> advancements.clearTriggers());
        saved.mpt$advancements().clear();
        for (LevelResource folder :
            List.of(LevelResource.PLAYER_DATA_DIR, LevelResource.PLAYER_STATS_DIR, LevelResource.PLAYER_ADVANCEMENTS_DIR)) {
            deleteFiles(server.getWorldPath(folder));
        }

        List<ServerPlayer> players = List.copyOf(list.getPlayers());
        int highestId = players.stream().mapToInt(Entity::getId).max().orElse(0);
        LevelInternals.of(overworld).mpt$setLastEntityId((highestId / ENTITY_ID_STEP + 1) * ENTITY_ID_STEP);

        for (ServerPlayer old : players) {
            var connection = (ServerGamePacketListenerImplAccessor) old.connection;
            Gate.of(old).mpt$dropUntilTeleport(connection.mpt$teleportId() + 1);
            old.setRespawnPosition(null, false);
            List.copyOf(old.entityTags()).forEach(old::removeTag);

            resetting = true;
            ServerPlayer player = list.respawn(old, false, Entity.RemovalReason.CHANGED_DIMENSION);
            resetting = false;
            connection.mpt$setPlayer(player);
            connection.mpt$setAwaitedPosition(null);
            connection.mpt$setWaitingForRespawn(false);
            connection.mpt$setClientLoadedTimeout(0);
            connection.mpt$setReceivedPosition(false);
            connection.mpt$setReceivedMovement(false);
            player.connection.resetPosition();

            player.getAbilities().flying = true;
            player.onUpdateAbilities();
        }
    }

    private static void deleteFiles(Path folder) {
        if (!Files.isDirectory(folder)) {
            return;
        }
        try (Stream<Path> files = Files.walk(folder)) {
            for (Path file : files.sorted(Comparator.reverseOrder()).toList()) {
                if (!file.equals(folder)) {
                    Files.delete(file);
                }
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
