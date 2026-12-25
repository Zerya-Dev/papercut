package mpt.driver;

import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.Map;
import java.util.Set;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.storage.SimpleRegionStorage;

/** Remembers what was written to region files, so that a reset can remove it. */
public final class StoredChunks {
    private static final Map<SimpleRegionStorage, Set<ChunkPos>> WRITTEN = new IdentityHashMap<>();

    public static synchronized void wrote(SimpleRegionStorage storage, ChunkPos pos) {
        WRITTEN.computeIfAbsent(storage, s -> new HashSet<>()).add(pos);
    }

    static synchronized void wipe() {
        for (var entry : Map.copyOf(WRITTEN).entrySet()) {
            for (ChunkPos pos : Set.copyOf(entry.getValue())) {
                entry.getKey().write(pos, () -> (CompoundTag) null);
            }
        }
        WRITTEN.clear();
    }

    private StoredChunks() {}
}
