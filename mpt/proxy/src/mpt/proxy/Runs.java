package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.function.IntFunction;

/**
 * A long list with few distinct values as `{"values": [...], "runs": "0*256 1*3840"}`. Values are listed in the order of
 * their first use, so equal content gives equal JSON whatever palette the server chose.
 */
final class Runs {
    private Runs() {}

    static <T> JsonObject encode(int size, IntFunction<T> at, Function<T, JsonElement> describe) {
        Map<T, Integer> values = new LinkedHashMap<>();
        T last = null;
        StringBuilder runs = new StringBuilder();
        int previous = -1;
        int length = 0;
        for (int i = 0; i <= size; i++) {
            T item = i < size ? at.apply(i) : null;
            if (item == last && i > 0 && i < size) {
                length++;
                continue;
            }
            last = item;
            int value = -1;
            if (i < size) {
                Integer known = values.putIfAbsent(item, values.size());
                value = known == null ? values.size() - 1 : known;
            }
            if (value != previous && length > 0) {
                runs.append(runs.isEmpty() ? "" : " ").append(previous).append('*').append(length);
                length = 0;
            }
            previous = value;
            length++;
        }
        JsonArray list = new JsonArray();
        values.keySet().forEach(item -> list.add(describe.apply(item)));
        JsonObject object = new JsonObject();
        object.add("values", list);
        object.add("runs", new JsonPrimitive(runs.toString()));
        return object;
    }

    static boolean is(JsonElement element) {
        return element instanceof JsonObject object && object.size() == 2 && object.has("values") && object.has("runs");
    }

    static List<JsonElement> decode(JsonObject object) {
        JsonArray values = object.getAsJsonArray("values");
        List<JsonElement> out = new ArrayList<>();
        for (String run : object.get("runs").getAsString().split(" ")) {
            int star = run.indexOf('*');
            JsonElement value = values.get(Integer.parseInt(run, 0, star, 10));
            for (int i = Integer.parseInt(run, star + 1, run.length(), 10); i > 0; i--) {
                out.add(value);
            }
        }
        return out;
    }
}
