package mpt.player;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;

/** For servers that run by the clock: keeps when a few blocks changed, and only counts all other changes. */
final class Watch {
    record Change(int[] pos, String state, long at) {}

    record Seen(long changes, List<Change> watched) {}

    private final Set<BlockPos> positions;
    private List<Change> watched = new ArrayList<>();
    private long changes;

    Watch(Set<BlockPos> positions) {
        this.positions = new HashSet<>(positions);
    }

    /** A block that was not watched so far is kept with its present state, so that the next change can be told. */
    void follow(BlockPos pos, BlockState state) {
        if (positions.add(pos) && state != null) {
            add(pos, Chunks.describe(state));
        }
    }

    void add(BlockPos pos, String state) {
        watched.add(new Change(new int[] {pos.getX(), pos.getY(), pos.getZ()}, state, now()));
    }

    /** Servers may send a block again that did not change, which does not count. */
    boolean isWatched(BlockPos pos, boolean changed) {
        if (changed) {
            changes++;
        }
        return positions.contains(pos);
    }

    Seen take() {
        var seen = new Seen(changes, watched);
        watched = new ArrayList<>();
        changes = 0;
        return seen;
    }

    /** Microseconds, only good for differences. */
    static long now() {
        return System.nanoTime() / 1000;
    }
}
