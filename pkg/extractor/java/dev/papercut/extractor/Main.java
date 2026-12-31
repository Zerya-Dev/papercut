package dev.papercut.extractor;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import dev.papercut.extractor.extractors.SyncedRegistries;
import dev.papercut.extractor.pack.BiomeLists;
import dev.papercut.extractor.pack.BlockFacts;
import dev.papercut.extractor.pack.BlockItems;
import dev.papercut.extractor.pack.BlockShapes;
import dev.papercut.extractor.pack.EffectColors;
import dev.papercut.extractor.pack.EntityFacts;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import net.minecraft.SharedConstants;
import net.minecraft.core.Registry;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.component.DataComponentInitializers;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.data.registries.VanillaRegistries;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.repository.ServerPacksSource;
import net.minecraft.server.packs.resources.MultiPackResourceManager;
import net.minecraft.tags.TagLoader;

/** Writes a data pack and one JSON file per extractor into the folder it is given. */
public final class Main {
    private static final List<Extractor> EXTRACTORS = List.of(new SyncedRegistries());

    public static void main(String[] args) throws IOException {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        loadTags();
        bindItemComponents();
        var folder = Path.of(args[0]);
        for (var extractor : EXTRACTORS) {
            var output = marked();
            output.add("data", extractor.extract());
            Files.writeString(folder.resolve(extractor.fileName()), new Gson().toJson(output) + "\n");
        }
        Files.writeString(folder.resolve("pack.mcmeta"), JsonText.of(packMetadata()));
        var shapes = new BlockShapes();
        for (var kind : List.of(shapes, new BlockFacts(shapes), new BlockItems(), new BiomeLists(), new EffectColors(),
                new EntityFacts())) {
            for (var entry : kind.extract().entrySet()) {
                var path = folder.resolve("data/minecraft/papercut").resolve(entry.getKey() + ".json");
                var output = marked();
                entry.getValue().asMap().forEach(output::add);
                Files.createDirectories(path.getParent());
                Files.writeString(path, JsonText.of(output));
            }
        }
    }

    /** The code of some blocks asks for tags, and without them it answers wrong. */
    private static void loadTags() {
        var vanilla = ServerPacksSource.createVanillaPackSource().fullResources();
        try (var resources = new MultiPackResourceManager(PackType.SERVER_DATA, List.of(vanilla))) {
            var registries = RegistryAccess.fromRegistryOfRegistries(BuiltInRegistries.REGISTRY);
            TagLoader.loadTagsForExistingRegistries(resources, registries).forEach(Registry.PendingTags::apply);
        }
    }

    /** Which mob a spawn egg makes is a component of the item, and items start without any. */
    private static void bindItemComponents() {
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(VanillaRegistries.createWorldLookup())
            .forEach(DataComponentInitializers.PendingComponents::apply);
    }

    /** `just guard` finds the files by this key, and the server compares the version. */
    private static JsonObject marked() {
        var output = new JsonObject();
        output.addProperty("extracted_from_minecraft", SharedConstants.getCurrentVersion().id());
        return output;
    }

    private static JsonObject packMetadata() {
        var version = SharedConstants.getCurrentVersion();
        var format = new Gson().toJsonTree(new int[] {
            version.packVersion(PackType.SERVER_DATA).major(), version.packVersion(PackType.SERVER_DATA).minor()});
        var pack = new JsonObject();
        pack.addProperty("description", "Minecraft " + version.id() + ", extracted by Papercut");
        pack.add("min_format", format);
        pack.add("max_format", format);
        var output = new JsonObject();
        output.add("pack", pack);
        return output;
    }
}
