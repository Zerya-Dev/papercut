package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Short one-line text for packets. */
final class Text {
    static final String TICK_CHANNEL = "mpt:tick";
    static final String COLUMNS = String.format("%6s %10s %5s %3s %-30s %7s  %s", "n", "ms", "tick", "dir", "packet", "bytes", "content");

    private Text() {}

    static Long marker(JsonObject line) {
        return line.has("data") && line.get("dir").getAsString().equals(Direction.TO_CLIENT.label)
                && line.get("data") instanceof JsonObject data && data.has("tick") && data.has("channel")
                && data.get("channel").getAsString().equals(TICK_CHANNEL) ? data.get("tick").getAsLong() : null;
    }

    static String line(JsonObject line, String tick, int width) {
        String start = String.format(Locale.ROOT, "%10.1f %5s %3s ", line.get("us").getAsLong() / 1000.0, tick, line.get("dir").getAsString());
        if (line.has("problem")) {
            return String.format("%6s ", "") + start + "PROBLEM " + line.get("problem").getAsString();
        }
        String phase = line.get("phase").getAsString();
        String name = (phase.equals("play") ? "" : phase + "/") + line.get("name").getAsString();
        String content = line.has("error") ? "ERROR id=" + (line.has("id") ? line.get("id") : "?") + " " + line.get("error").getAsString()
                + ", starts with " + line.get("head").getAsString() : top(line.get("data"));
        String text = String.format(Locale.ROOT, "%6d %s%-30s %7d  %s", line.get("n").getAsInt(), start, name,
                line.get("size").getAsInt(), content);
        return cut(text, width);
    }

    /** What a list of packets needs of one, without its fields. */
    static JsonObject brief(Capture.Line line, int width) {
        JsonObject out = new JsonObject();
        for (String field : List.of("n", "us", "dir", "phase", "name", "size", "error", "problem")) {
            if (line.json().has(field)) {
                out.add(field, line.json().get(field));
            }
        }
        if (line.tick() != null) {
            out.addProperty("tick", line.tick());
        }
        if (line.json().has("data")) {
            out.addProperty("text", cut(top(line.data()), width));
        }
        return out;
    }

    static String cut(String text, int width) {
        return text.length() <= width ? text : text.substring(0, width - 1) + "…";
    }

    static String top(JsonElement data) {
        return data instanceof JsonObject object && !Runs.is(object) ? fields(object, " ") : brief(data);
    }

    static String brief(JsonElement value) {
        return switch (value) {
            case null -> "";
            case JsonObject object when Runs.is(object) -> "<" + join(Runs.decode(object).stream().distinct().toList(), "|") + ">";
            case JsonObject object -> "{" + fields(object, ",") + "}";
            case JsonArray array when !array.isEmpty() && array.get(0) instanceof JsonObject first && first.has("blocks") -> sections(array);
            case JsonArray array -> "[" + join(array, ",") + "]";
            case JsonElement other -> other.isJsonPrimitive() ? other.getAsString() : other.toString();
        };
    }

    private static String fields(JsonObject object, String separator) {
        StringBuilder text = new StringBuilder();
        object.asMap().forEach((key, value) ->
                text.append(text.isEmpty() ? "" : separator).append(key).append('=').append(brief(value)));
        return text.toString();
    }

    private static String join(Iterable<JsonElement> items, String separator) {
        StringBuilder text = new StringBuilder();
        items.forEach(item -> text.append(text.isEmpty() ? "" : separator).append(brief(item)));
        return text.toString();
    }

    private static String sections(JsonArray sections) {
        Set<String> blocks = new LinkedHashSet<>();
        for (JsonElement section : sections) {
            section.getAsJsonObject().getAsJsonObject("blocks").getAsJsonArray("values").forEach(value -> blocks.add(value.getAsString()));
        }
        return sections.size() + " of <" + String.join("|", blocks) + ">";
    }
}
