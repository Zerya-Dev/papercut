package mpt.player;

import net.minecraft.core.RegistryAccess;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.resources.RegistryDataLoader;
import net.minecraft.server.packs.resources.MultiPackResourceManager;
import net.minecraft.tags.TagLoader;
import net.minecraft.util.Util;

/** What the build runs once to fill the AOT cache of the JVM: most of a join, without a server. */
final class Training {
    static void run(MultiPackResourceManager vanilla) {
        RegistryAccess.Frozen builtIn = RegistryAccess.fromRegistryOfRegistries(BuiltInRegistries.REGISTRY);
        var tags = TagLoader.loadTagsForExistingRegistries(vanilla, builtIn);
        var synced = RegistryDataLoader.load(
            vanilla,
            TagLoader.buildUpdatedLookups(builtIn, tags),
            RegistryDataLoader.SYNCHRONIZED_REGISTRIES,
            Util.backgroundExecutor()).join();
        var registries = Registries.combine(builtIn, tags, synced);
        Tick.readableIn(GameProtocols.CLIENTBOUND_TEMPLATE.bind(RegistryFriendlyByteBuf.decorator(registries)));
    }

    private Training() {}
}
