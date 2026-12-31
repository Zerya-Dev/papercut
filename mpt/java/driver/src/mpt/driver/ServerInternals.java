package mpt.driver;

import java.util.Map;
import java.util.UUID;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.permissions.LevelBasedPermissionSet;

/** Mixed into {@link MinecraftServer}. */
public interface ServerInternals {
    void mpt$setTickCount(int count);

    void mpt$runWaitingTasks();

    /** The players whose rights a test set. Everyone else is an operator of level 4. */
    Map<UUID, LevelBasedPermissionSet> mpt$rights();
}
