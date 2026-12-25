package mpt.driver;

import it.unimi.dsi.fastutil.longs.LongLinkedOpenHashSet;
import java.util.function.Consumer;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.Level;

/**
 * Where blocks changed since the last reset. Vanilla does not tell players about every change, for example when a
 * piston pulls its head in, so they may still see a block where the server has none.
 */
public final class TouchedBlocks {
    private static final LongLinkedOpenHashSet OVERWORLD = new LongLinkedOpenHashSet();

    public static void add(Level level, BlockPos pos) {
        if (level.dimension() == Level.OVERWORLD && Thread.currentThread() == Driver.serverThread()) {
            OVERWORLD.add(pos.asLong());
        }
    }

    static void takeAll(Consumer<BlockPos> user) {
        long[] touched = OVERWORLD.toLongArray();
        OVERWORLD.clear();
        for (long pos : touched) {
            user.accept(BlockPos.of(pos));
        }
    }

    private TouchedBlocks() {}
}
