package mpt.generator;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.BlockPos;
import net.minecraft.core.SectionPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LightLayer;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LightChunk;
import net.minecraft.world.level.chunk.LightChunkGetter;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.lighting.LevelLightEngine;

/** The light of 3 x 3 chunks. There are no others, so nothing shines in from outside. */
final class Lights implements LightChunkGetter {
    private static final int SKY_BITS = 4;

    private final World world;
    private final ChunkPos middle;
    private final Map<ChunkPos, ProtoChunk> chunks;
    private final BlockGetter level;
    private final LevelLightEngine engine;

    /** These chunks have their blocks already. */
    Lights(World world, ChunkPos middle, Map<ChunkPos, ProtoChunk> chunks) {
        this.world = world;
        this.middle = middle;
        this.chunks = chunks;
        level = FakeLevel.of(world, null);
        engine = new LevelLightEngine(this, true, world.dimensionType.hasSkyLight());
        for (var chunk : chunks.values()) {
            begin(chunk);
        }
        for (var pos : chunks.keySet()) {
            engine.propagateLightSources(pos);
        }
        settle();
    }

    private void begin(ProtoChunk chunk) {
        chunk.initializeLightSources();
        chunk.setPersistedStatus(ChunkStatus.INITIALIZE_LIGHT);
        chunk.setLightEngine(engine);
        var sections = chunk.getSections();
        for (var i = 0; i < sections.length; i++) {
            if (!sections[i].hasOnlyAir()) {
                engine.updateSectionStatus(SectionPos.of(chunk.getPos(), chunk.getSectionYFromSectionIndex(i)), false);
            }
        }
        engine.setLightEnabled(chunk.getPos(), true);
    }

    private void settle() {
        while (engine.hasLightWork()) {
            engine.runLightUpdates();
        }
    }

    @Override
    public LightChunk getChunkForLighting(int x, int z) {
        return chunks.get(new ChunkPos(x, z));
    }

    @Override
    public BlockGetter getLevel() {
        return level;
    }

    LevelLightEngine engine() {
        return engine;
    }

    /** One number for each block: the light of blocks, plus 16 times the light of the sky. */
    Box levels() {
        var lamps = engine.getLayerListener(LightLayer.BLOCK);
        var sky = engine.getLayerListener(LightLayer.SKY);
        var hasSky = world.dimensionType.hasSkyLight();
        var corner = new ChunkPos(middle.x() - 1, middle.z() - 1);
        var from = new int[] {corner.getMinBlockX(), world.minY(), corner.getMinBlockZ()};
        return Box.ofNumbers(from, new int[] {48, world.height(), 48}, Byte.BYTES, (x, y, z) -> {
            var pos = new BlockPos(from[0] + x, from[1] + y, from[2] + z);
            return lamps.getLightValue(pos) + (hasSky ? sky.getLightValue(pos) << SKY_BITS : 0);
        });
    }

    /**
     * Runs lines around chunk 0, 0 and answers each `check` with the light. `kinds block block ...` are the blocks for chance:
     * `random seed percent height` fills so much of the lowest layers from y 0, and `change seed count height` then sets so many
     * places, half of them to air. The others are `fill x y z x y z block` and `set x y z block`.
     */
    static List<Object> run(World world, JsonArray lines, boolean whole) throws InvalidRequest {
        var middle = new ChunkPos(0, 0);
        var chunks = new HashMap<ChunkPos, ProtoChunk>();
        for (var pos : Decoration.around(middle, 1)) {
            chunks.put(pos, world.emptyChunk(pos));
        }
        var kinds = new ArrayList<BlockState>();
        var answers = new ArrayList<Object>();
        Lights lights = null;
        for (JsonElement line : lines) {
            var words = line.getAsString().split(" ");
            switch (words[0]) {
                case "kinds" -> {
                    kinds.clear();
                    for (var i = 1; i < words.length; i++) {
                        kinds.add(parse(words[i]));
                    }
                }
                case "random" -> scatter(chunks, kinds, Long.parseLong(words[1]), number(words[2]), number(words[3]));
                case "change" -> change(chunks, kinds, Long.parseLong(words[1]), number(words[2]), number(words[3]));
                case "set" -> set(chunks, number(words[1]), number(words[2]), number(words[3]), parse(words[4]));
                case "fill" -> {
                    var state = parse(words[7]);
                    for (var y = number(words[2]); y <= number(words[5]); y++) {
                        for (var z = number(words[3]); z <= number(words[6]); z++) {
                            for (var x = number(words[1]); x <= number(words[4]); x++) {
                                set(chunks, x, y, z, state);
                            }
                        }
                    }
                }
                case "check" -> {
                    if (lights == null) {
                        lights = new Lights(world, middle, chunks);
                    }
                    lights.settle();
                    answers.add(whole ? lights.levels().describe() : lights.levels().hash());
                }
                default -> throw InvalidRequest.invalid("unknown line: " + line.getAsString());
            }
        }
        return answers;
    }

    private static void scatter(Map<ChunkPos, ProtoChunk> chunks, List<BlockState> kinds, long seed, int percent, int height) {
        var random = new Random(seed);
        for (var x = -16; x < 32; x++) {
            for (var z = -16; z < 32; z++) {
                for (var y = 0; y < height; y++) {
                    if (random.nextInt(100) < percent) {
                        set(chunks, x, y, z, kinds.get(random.nextInt(kinds.size())));
                    }
                }
            }
        }
    }

    private static void change(Map<ChunkPos, ProtoChunk> chunks, List<BlockState> kinds, long seed, int count, int height) {
        var random = new Random(seed);
        for (var i = 0; i < count; i++) {
            var x = random.nextInt(48) - 16;
            var z = random.nextInt(48) - 16;
            var y = random.nextInt(height);
            set(chunks, x, y, z, random.nextInt(100) < 50 ? Blocks.AIR.defaultBlockState() : kinds.get(random.nextInt(kinds.size())));
        }
    }

    private static void set(Map<ChunkPos, ProtoChunk> chunks, int x, int y, int z, BlockState state) {
        chunks.get(new ChunkPos(x >> 4, z >> 4)).setBlockState(new BlockPos(x, y, z), state);
    }

    private static int number(String word) {
        return Integer.parseInt(word);
    }

    private static BlockState parse(String text) throws InvalidRequest {
        try {
            return BlockStateParser.parseForBlock(BuiltInRegistries.BLOCK, text, false).blockState();
        } catch (CommandSyntaxException error) {
            throw InvalidRequest.invalid(error.getMessage());
        }
    }
}
