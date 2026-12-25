package mpt.generator;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;
import net.minecraft.SharedConstants;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.Registry;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.component.DataComponentInitializers;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.RegistryDataLoader;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.RegistryLayer;
import net.minecraft.server.packs.PackLocationInfo;
import net.minecraft.server.packs.PackResources;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.PathPackResources;
import net.minecraft.server.packs.repository.PackSource;
import net.minecraft.server.packs.repository.ServerPacksSource;
import net.minecraft.server.packs.resources.MultiPackResourceManager;
import net.minecraft.tags.TagLoader;

/** The registries with vanilla's data pack and others on top of it, without a server or a world folder. */
record Game(HolderLookup.Provider lookups, RegistryAccess.Frozen world, RegistryAccess.Frozen dimensions, RegistryAccess registries,
            MinecraftServer server) {
    static Game load(List<Path> packs) throws Exception {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        var resources = new ArrayList<PackResources>();
        resources.add(ServerPacksSource.createVanillaPackSource().fullResources());
        for (var pack : packs) {
            var info = new PackLocationInfo(pack.toString(), Component.literal(pack.toString()), PackSource.DEFAULT, Optional.empty());
            resources.add(new PathPackResources(info, pack));
        }
        var manager = new MultiPackResourceManager(PackType.SERVER_DATA, resources);
        var layers = RegistryLayer.createRegistryAccess();
        var tags = TagLoader.loadTagsForExistingRegistries(manager, layers.getLayer(RegistryLayer.STATIC));
        var context = TagLoader.buildUpdatedLookups(layers.getAccessForLoading(RegistryLayer.WORLD), tags);
        var world = RegistryDataLoader.load(manager, context, RegistryDataLoader.WORLD_REGISTRIES, Runnable::run).get();
        var all = Stream.concat(context.stream(), world.listRegistries()).toList();
        var dimensions = RegistryDataLoader.load(manager, all, RegistryDataLoader.DIMENSION_REGISTRIES, Runnable::run).get();
        // Without this the block tags stay empty, and carving and heightmaps are wrong without an error.
        tags.forEach(Registry.PendingTags::apply);
        var registries = layers.replaceFrom(RegistryLayer.WORLD, world).compositeAccess();
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(registries).forEach(DataComponentInitializers.PendingComponents::apply);
        return new Game(HolderLookup.Provider.create(all.stream()), world, dimensions, registries,
            Templates.serverWith(manager));
    }
}
