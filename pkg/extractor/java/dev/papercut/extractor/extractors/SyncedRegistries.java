package dev.papercut.extractor.extractors;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import dev.papercut.extractor.Extractor;
import net.minecraft.resources.RegistryDataLoader;

/** The registries that a server sends to its clients, in the order in which it sends them. */
public final class SyncedRegistries implements Extractor {
    @Override
    public String fileName() {
        return "synced_registries.json";
    }

    @Override
    public JsonElement extract() {
        var output = new JsonArray();
        for (var registry : RegistryDataLoader.SYNCHRONIZED_REGISTRIES) {
            output.add(registry.key().identifier().toString());
        }
        return output;
    }
}
