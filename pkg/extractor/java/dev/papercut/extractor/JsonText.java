package dev.papercut.extractor;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.stream.Collectors;

/** JSON for people: objects go over several lines, lists stay on one. */
final class JsonText {
    private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().create();

    private JsonText() {}

    static String of(JsonObject object) {
        return write(object, "") + "\n";
    }

    private static String write(JsonElement element, String indent) {
        if (!(element instanceof JsonObject object) || object.isEmpty()) {
            return GSON.toJson(element);
        }
        return object.entrySet().stream()
            .map(entry -> indent + "  " + GSON.toJson(entry.getKey()) + ": " + write(entry.getValue(), indent + "  "))
            .collect(Collectors.joining(",\n", "{\n", "\n" + indent + "}"));
    }
}
