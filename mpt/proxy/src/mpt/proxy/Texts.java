package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Writes a chat component the way it reads: `⟦red⟧⟪commands.setblock.failed⟫`. Two components that look the same in every
 * language become the same string, however they are nested.
 */
final class Texts {
    private static final Set<String> CONTENT = Set.of("text", "translate", "keybind", "score", "selector", "nbt", "object");
    private static final Set<String> STYLE = Set.of("color", "bold", "italic", "underlined", "strikethrough", "obfuscated", "font", "shadow_color");
    private static final Set<String> HIDDEN = Set.of("click_event", "hover_event", "insertion");
    private static final Set<String> OTHER = Set.of("type", "with", "fallback", "extra", "separator", "interpret", "block", "entity",
            "storage", "source", "sprite", "atlas", "player", "hat");

    private final StringBuilder out = new StringBuilder();
    private String written;

    private Texts(Map<String, String> style) {
        written = describe(style);
    }

    /** Replaces every component inside `data`. */
    static JsonElement simplify(JsonElement data, Runnable hidden) {
        if (isText(data)) {
            Texts text = new Texts(Map.of());
            text.add(data, Map.of(), hidden);
            return new JsonPrimitive(text.out.toString());
        }
        if (data instanceof JsonObject object) {
            object.asMap().replaceAll((name, value) -> simplify(value, hidden));
        } else if (data instanceof JsonArray array) {
            array.asList().replaceAll(value -> simplify(value, hidden));
        }
        return data;
    }

    private static boolean isText(JsonElement data) {
        return data instanceof JsonObject object && object.keySet().stream().anyMatch(CONTENT::contains)
                && object.keySet().stream().allMatch(key -> CONTENT.contains(key) || STYLE.contains(key) || HIDDEN.contains(key) || OTHER.contains(key));
    }

    private void add(JsonElement part, Map<String, String> outer, Runnable hidden) {
        if (part instanceof JsonArray parts) {
            Map<String, String> style = parts.isEmpty() ? outer : style(parts.get(0), outer);
            for (JsonElement each : parts) {
                add(each, style, hidden);
            }
            return;
        }
        if (!(part instanceof JsonObject object)) {
            write(part.getAsString(), outer);
            return;
        }
        if (object.keySet().stream().anyMatch(HIDDEN::contains)) {
            hidden.run();
        }
        Map<String, String> style = style(object, outer);
        write(content(object, style, hidden), style);
        if (object.get("extra") instanceof JsonArray extra) {
            extra.forEach(each -> add(each, style, hidden));
        }
    }

    private static String content(JsonObject object, Map<String, String> style, Runnable hidden) {
        if (object.has("text")) {
            return object.get("text").getAsString();
        }
        if (object.has("translate")) {
            StringBuilder text = new StringBuilder("⟪").append(object.get("translate").getAsString());
            if (object.has("fallback")) {
                text.append(" or ").append(object.get("fallback").getAsString());
            }
            if (object.get("with") instanceof JsonArray words) {
                for (JsonElement word : words) {
                    Texts inner = new Texts(style);
                    inner.add(word, style, hidden);
                    text.append(", ").append(inner.out);
                }
            }
            return text.append("⟫").toString();
        }
        JsonObject rest = object.deepCopy();
        rest.keySet().removeIf(key -> STYLE.contains(key) || HIDDEN.contains(key) || key.equals("extra"));
        return "⟪" + rest + "⟫";
    }

    private static Map<String, String> style(JsonElement part, Map<String, String> outer) {
        if (!(part instanceof JsonObject object)) {
            return outer;
        }
        Map<String, String> style = new TreeMap<>(outer);
        STYLE.stream().filter(object::has).forEach(key -> style.put(key, Text.brief(object.get(key))));
        return style;
    }

    private void write(String text, Map<String, String> style) {
        if (text.isEmpty()) {
            return;
        }
        String now = describe(style);
        if (!now.equals(written)) {
            out.append('⟦').append(now.isEmpty() ? "plain" : now).append('⟧');
            written = now;
        }
        out.append(text);
    }

    private static String describe(Map<String, String> style) {
        StringBuilder text = new StringBuilder();
        new TreeMap<>(style).forEach((key, value) -> {
            if (!value.equals("false")) {
                text.append(text.isEmpty() ? "" : " ").append(value.equals("true") ? key : key.equals("color") ? value : key + "=" + value);
            }
        });
        return text.toString();
    }
}
