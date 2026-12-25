package mpt.driver;

import net.fabricmc.loader.api.entrypoint.PreLaunchEntrypoint;
import org.spongepowered.asm.mixin.MixinEnvironment;

/** Applies every mixin, which writes the changed classes to `.mixin.out`, and ends before the game starts. */
public final class Export implements PreLaunchEntrypoint {
    @Override
    public void onPreLaunch() {
        MixinEnvironment.getCurrentEnvironment().audit();
        System.exit(0);
    }
}
