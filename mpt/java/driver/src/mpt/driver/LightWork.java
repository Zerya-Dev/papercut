package mpt.driver;

import net.minecraft.server.level.ThreadedLevelLightEngine;

/** Mixed into {@link ThreadedLevelLightEngine}. */
public interface LightWork {
    long[] mpt$takeChangedChunks();
}
