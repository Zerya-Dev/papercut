package mpt.generator;

import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.FileToIdConverter;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.dedicated.DedicatedServer;
import net.minecraft.server.packs.resources.ResourceManager;
import net.minecraft.util.datafix.DataFixers;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplateManager;
import net.minecraft.world.level.levelgen.structure.templatesystem.loader.ResourceManagerTemplateSource;

/** Fossils and wells are templates, which features take from the server. A real manager needs a world folder. */
final class Templates {
    private Templates() {}

    /** A server that only has templates. */
    static MinecraftServer serverWith(ResourceManager resources) {
        var source = new ResourceManagerTemplateSource(DataFixers.getDataFixer(), BuiltInRegistries.BLOCK, resources,
            new FileToIdConverter("structure", ".nbt"));
        var manager = Hidden.withoutConstructor(StructureTemplateManager.class);
        Hidden.set(StructureTemplateManager.class, manager, "structureRepository", new ConcurrentHashMap<>());
        Hidden.set(StructureTemplateManager.class, manager, "resourceManagerSource", source);
        Hidden.set(StructureTemplateManager.class, manager, "sources", List.of(source));
        var server = Hidden.withoutConstructor(DedicatedServer.class);
        Hidden.set(MinecraftServer.class, server, "structureTemplateManager", manager);
        return server;
    }
}
