package mpt.driver;

import net.minecraft.server.level.ServerLevel;

/** Mixed into {@link ServerLevel}. */
public interface LevelInternals {
    void mpt$forgetBlockEvents();

    void mpt$setLastEntityId(int id);

    static LevelInternals of(ServerLevel level) {
        return (LevelInternals) level;
    }
}
