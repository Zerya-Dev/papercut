package mpt.generator;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.function.Consumer;
import java.util.stream.IntStream;
import java.util.stream.Stream;
import net.minecraft.server.level.GenerationChunkHolder;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.status.ChunkStatus;

/** Makes many finished chunks side by side, to measure how long that takes. */
final class Square {
    record Timing(long terrain, long decoration, String hash) {}

    private final World world;
    private final ChunkPos corner;
    private final int side;
    private final Map<ChunkPos, ProtoChunk> chunks = new ConcurrentHashMap<>();

    Square(World world, ChunkPos corner, int side) {
        this.world = world;
        this.corner = corner;
        this.side = side;
    }

    Timing time(ExecutorService pool) throws Exception {
        var terrain = measure(pool, places(1).toList(), pos -> {
            var chunk = new ChunkLayers(world, pos).build();
            chunk.setPersistedStatus(ChunkStatus.TERRAIN);
            chunks.put(pos, chunk);
        });
        // A server has these already, too.
        var structures = world.structures == null ? null : world.structures.copy();
        if (structures != null) {
            chunks.values().forEach(structures::addTo);
        }
        var holders = new HashMap<ChunkPos, GenerationChunkHolder>();
        places(Decoration.REACH).forEach(pos ->
            holders.put(pos, new Decoration.Holder(pos, chunks.containsKey(pos) ? chunks.get(pos) : Decoration.farAway(world, structures, pos))));
        var level = FakeLevel.of(world, structures);
        var decoration = 0L;
        for (var phase = 0; phase < 9; phase++) {
            var now = phase;
            var free = places(0).filter(pos -> Math.floorMod(pos.x(), 3) + 3 * Math.floorMod(pos.z(), 3) == now).toList();
            decoration += measure(pool, free, pos ->
                Decoration.decorate(world, level, structures, chunks.get(pos), (x, z) -> holders.get(new ChunkPos(x, z)), null, null));
        }
        return new Timing(terrain, decoration, hash());
    }

    private static long measure(ExecutorService pool, List<ChunkPos> places, Consumer<ChunkPos> work) throws Exception {
        var started = System.nanoTime();
        List<? extends Future<?>> running = places.stream().map(pos -> pool.submit(() -> work.accept(pos))).toList();
        for (var one : running) {
            one.get();
        }
        return System.nanoTime() - started;
    }

    /** The chunks of the square and so many around it. */
    private Stream<ChunkPos> places(int around) {
        var length = side + 2 * around;
        return IntStream.range(0, length * length)
            .mapToObj(at -> new ChunkPos(corner.x() - around + at / length, corner.z() - around + at % length));
    }

    private String hash() {
        var names = new HashMap<BlockState, Long>();
        var hash = new Hash();
        for (var x = 0; x < side * 16; x++) {
            for (var z = 0; z < side * 16; z++) {
                var chunk = chunks.get(new ChunkPos(corner.x() + (x >> 4), corner.z() + (z >> 4)));
                for (var y = 0; y < world.height(); y++) {
                    var state = chunk.getSection(y >> 4).getBlockState(x & 15, y & 15, z & 15);
                    hash.add(names.computeIfAbsent(state, it -> Hash.of(ChunkLayers.name(it))), 8);
                }
            }
        }
        return hash.toString();
    }
}
