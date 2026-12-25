package dev.papercut.extractor;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import dev.papercut.extractor.extractors.BlockStates;
import dev.papercut.extractor.extractors.PlacingItems;
import dev.papercut.extractor.extractors.SyncedRegistries;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;

/** Writes one JSON file per extractor into the folder it is given. */
public final class Main {
    private static final List<Extractor> EXTRACTORS =
        List.of(new BlockStates(), new PlacingItems(), new SyncedRegistries());

    public static void main(String[] args) throws IOException {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        var folder = Path.of(args[0]);
        var gson = new Gson();
        for (var extractor : EXTRACTORS) {
            var output = new JsonObject();
            // `just guard` finds the files by this key, and the server compares the version.
            output.addProperty("extracted_from_minecraft", SharedConstants.getCurrentVersion().id());
            output.add("data", extractor.extract());
            Files.writeString(folder.resolve(extractor.fileName()), gson.toJson(output) + "\n");
        }
    }
}
