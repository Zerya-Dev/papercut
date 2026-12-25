package dev.papercut.extractor;

import com.google.gson.JsonObject;
import java.util.Map;

/** One kind of our own in the vanilla pack, with a file for each entry. */
public interface PackKind {
    /** The files by their path in {@code data/minecraft/papercut}, without the ending. */
    Map<String, JsonObject> extract();
}
