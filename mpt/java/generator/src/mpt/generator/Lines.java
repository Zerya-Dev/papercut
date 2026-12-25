package mpt.generator;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

/** A layer that is a text. */
record Lines(List<String> lines) implements Values {
    @Override
    public String hash() {
        var hash = new Hash();
        for (var line : lines) {
            for (var part : (line + "\n").getBytes(StandardCharsets.UTF_8)) {
                hash.add(part, 1);
            }
        }
        return hash.toString();
    }

    @Override
    public Map<String, Object> describe() {
        return Map.of("lines", lines);
    }
}
