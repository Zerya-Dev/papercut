package mpt.player;

import java.util.ArrayList;
import java.util.BitSet;
import java.util.List;
import net.minecraft.network.protocol.game.ClientboundLightUpdatePacketData;

/** The light of a chunk as the server told it. */
final class Light {
    private static final byte[] DARK = new byte[2048];
    private static final int FULL = 15;

    private final boolean hasSky;
    /** From one section below the blocks to one above them, null where the server says nothing. */
    private final byte[][] sky;
    private final byte[][] lamps;

    Light(int sectionCount, boolean hasSky) {
        this.hasSky = hasSky;
        sky = new byte[sectionCount + 2][];
        lamps = new byte[sectionCount + 2][];
    }

    void take(ClientboundLightUpdatePacketData data) {
        take(sky, data.skyYMask(), data.emptySkyYMask(), data.skyUpdates());
        take(lamps, data.blockYMask(), data.emptyBlockYMask(), data.blockUpdates());
    }

    private static void take(byte[][] into, BitSet lit, BitSet dark, List<byte[]> levels) {
        var next = 0;
        for (var i = 0; i < into.length; i++) {
            if (lit.get(i)) {
                into[i] = levels.get(next++);
            } else if (dark.get(i)) {
                into[i] = DARK;
            }
        }
    }

    /**
     * Runs of equal light with y fastest, then z, then x: a number and how often it follows, in turns. The number is the light
     * of blocks, plus 16 times that of the sky.
     */
    List<Integer> runs() {
        var runs = new ArrayList<Integer>();
        var height = (lamps.length - 2) * 16;
        for (var at = 0; at < 256 * height; at++) {
            var level = level(at / height >> 4, at % height, at / height & 15);
            var last = runs.size() - 1;
            if (last > 0 && runs.get(last - 1) == level) {
                runs.set(last, runs.get(last) + 1);
            } else {
                runs.add(level);
                runs.add(1);
            }
        }
        return runs;
    }

    private int level(int x, int y, int z) {
        var section = (y >> 4) + 1;
        return at(lamps[section], x, y & 15, z) + (hasSky ? sky(section, x, y & 15, z) << 4 : 0);
    }

    private int sky(int section, int x, int y, int z) {
        for (var i = section; i < sky.length; i++) {
            if (sky[i] != null) {
                return at(sky[i], x, i == section ? y : 0, z);
            }
        }
        return FULL;
    }

    private static int at(byte[] levels, int x, int y, int z) {
        return levels == null ? 0 : levels[y << 7 | z << 3 | x >> 1] >> ((x & 1) << 2) & 15;
    }
}
