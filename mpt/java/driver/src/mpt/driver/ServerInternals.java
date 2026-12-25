package mpt.driver;

import net.minecraft.server.MinecraftServer;

/** Mixed into {@link MinecraftServer}. */
public interface ServerInternals {
    void mpt$setTickCount(int count);

    void mpt$runWaitingTasks();
}
