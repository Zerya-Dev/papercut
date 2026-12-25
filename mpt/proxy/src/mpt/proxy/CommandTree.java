package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.TreeMap;

/** Names the nodes of a commands packet by their path, such as `gamerule/pvp/value`, instead of by their index. */
final class CommandTree {
    private CommandTree() {}

    static JsonObject byName(JsonObject packet) {
        List<JsonElement> entries = packet.getAsJsonArray("entries").asList();
        Map<Integer, String> paths = new HashMap<>();
        Queue<Integer> queue = new ArrayDeque<>();
        int root = packet.get("rootIndex").getAsInt();
        paths.put(root, "");
        queue.add(root);
        while (!queue.isEmpty()) {
            int parent = queue.remove();
            String prefix = paths.get(parent).isEmpty() ? "" : paths.get(parent) + "/";
            for (int child : children(entries, parent)) {
                if (paths.putIfAbsent(child, prefix + name(entries, child)) == null) {
                    queue.add(child);
                }
            }
        }
        Map<String, JsonElement> sorted = new TreeMap<>();
        paths.forEach((index, path) -> {
            JsonObject entry = entries.get(index).getAsJsonObject();
            JsonObject node = new JsonObject();
            node.add("stub", entry.get("stub"));
            node.add("flags", entry.get("flags"));
            // Without a redirect the index is 0, the root.
            node.addProperty("redirect", paths.get(entry.get("redirect").getAsInt()));
            JsonArray children = new JsonArray();
            children(entries, index).forEach(child -> children.add(name(entries, child)));
            node.add("children", children);
            sorted.put("/" + path, node);
        });
        JsonObject nodes = new JsonObject();
        sorted.forEach(nodes::add);
        if (paths.size() < entries.size()) {
            nodes.addProperty("unreachable", entries.size() - paths.size());
        }
        return nodes;
    }

    private static List<Integer> children(List<JsonElement> entries, int index) {
        List<Integer> children = new ArrayList<>();
        entries.get(index).getAsJsonObject().getAsJsonArray("children").forEach(child -> children.add(child.getAsInt()));
        children.sort(Comparator.comparing(child -> name(entries, child)));
        return children;
    }

    private static String name(List<JsonElement> entries, int index) {
        return entries.get(index).getAsJsonObject().get("stub") instanceof JsonObject stub ? stub.get("id").getAsString() : "";
    }
}
