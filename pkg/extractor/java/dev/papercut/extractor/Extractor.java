package dev.papercut.extractor;

import com.google.gson.JsonElement;

/** One kind of data that Mojang's data generator does not write. */
public interface Extractor {
    String fileName();

    JsonElement extract();
}
