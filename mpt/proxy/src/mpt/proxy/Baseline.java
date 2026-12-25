package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Stream;

/**
 * The accepted differences between two servers, each with a reason. The file names packets, fields and counts but never
 * holds their content, because that content belongs to Mojang.
 */
final class Baseline {
    private static final String ABOUT = "Accepted differences between two servers, for `just proxy compare <a> <b> --baseline`. "
            + "Without test, player or count an entry holds for every one of them. Names and reasons only: never put the content of a packet here.";

    private static final Set<String> KEYS = Set.of("test", "player", "difference", "packet", "ticks", "fields", "count", "reason");

    /** `player` is null when the capture does not tell who played. */
    record Place(String test, String player) {
        @Override
        public String toString() {
            return player == null ? test : test + ", " + player;
        }
    }

    /** The parts that are null hold for all. `fields` belong to `changed` and `ticks` to `moved`. */
    private static final class Entry {
        final String test;
        final String player;
        final String difference;
        final String packet;
        final Long ticks;
        final Set<String> fields = new TreeSet<>();
        final String reason;
        Integer count;

        final Map<Place, Integer> seen = new HashMap<>();
        final Set<String> seenFields = new HashSet<>();

        Entry(String test, String player, String difference, String packet, Long ticks, Integer count, String reason) {
            this.test = test;
            this.player = player;
            this.difference = difference;
            this.packet = packet;
            this.ticks = ticks;
            this.count = count;
            this.reason = reason;
        }

        boolean holdsFor(Place place) {
            return (test == null || test.equals(place.test)) && (player == null || player.equals(place.player));
        }

        /** Whether it accepts the difference, or some of its fields. */
        boolean covers(Place place, Compare.Difference other, Set<String> open) {
            return holdsFor(place) && difference.equals(other.kind().word) && packet.equals(other.packet()) && Objects.equals(ticks, other.moved())
                    && (fields.isEmpty() || fields.stream().anyMatch(open::contains));
        }

        int most() {
            return seen.values().stream().max(Integer::compare).orElse(0);
        }

        String text() {
            return difference + ": " + packet + (ticks == null ? "" : " by " + ticks) + (fields.isEmpty() ? "" : " (" + String.join(", ", fields) + ")")
                    + (test == null ? "" : " in " + new Place(test, player));
        }
    }

    record Verdict(List<Compare.Difference> fresh, int accepted) {}

    private final Path file;
    private final List<Entry> entries = new ArrayList<>();
    private final Set<Place> judged = new HashSet<>();

    private Baseline(Path file) {
        this.file = file;
    }

    /** A missing file is an empty baseline only for someone who is about to write it. */
    static Baseline load(Path file, boolean mayBeMissing) throws IOException {
        Baseline baseline = new Baseline(file);
        if (!Files.exists(file)) {
            if (mayBeMissing) {
                return baseline;
            }
            throw new UsageError("no baseline " + file + ", create it with --accept \"why\"");
        }
        int number = 0;
        try {
            for (JsonElement each : JsonParser.parseString(Files.readString(file)).getAsJsonObject().getAsJsonArray("accepted")) {
                number++;
                baseline.entries.add(entry(each.getAsJsonObject()));
            }
        } catch (JsonParseException | IllegalStateException | NullPointerException | NumberFormatException e) {
            throw new UsageError(file + (number == 0 ? " has no list \"accepted\"" : ": entry " + number + " needs difference, packet and reason"));
        } catch (UsageError e) {
            throw new UsageError(file + ": entry " + number + " " + e.getMessage());
        }
        return baseline;
    }

    private static Entry entry(JsonObject json) {
        for (String key : json.keySet()) {
            if (!KEYS.contains(key)) {
                throw new UsageError("has the unknown key " + key);
            }
        }
        Entry entry = new Entry(text(json, "test"), text(json, "player"), json.get("difference").getAsString(), json.get("packet").getAsString(),
                json.has("ticks") ? (Long) json.get("ticks").getAsLong() : null, json.has("count") ? (Integer) json.get("count").getAsInt() : null,
                json.get("reason").getAsString());
        if (Stream.of(Compare.Kind.values()).noneMatch(kind -> kind.word.equals(entry.difference))) {
            throw new UsageError("has the unknown difference " + entry.difference);
        }
        if (entry.reason.isBlank()) {
            throw new UsageError("has no reason");
        }
        if (json.has("fields")) {
            json.getAsJsonArray("fields").forEach(field -> entry.fields.add(field.getAsString()));
        }
        if (entry.difference.equals(Compare.Kind.CHANGED.word) == entry.fields.isEmpty()) {
            throw new UsageError(entry.fields.isEmpty() ? "needs fields" : "may not have fields");
        }
        return entry;
    }

    private static String text(JsonObject json, String key) {
        return json.has(key) ? json.get(key).getAsString() : null;
    }

    Verdict judge(Place place, List<Compare.Difference> differences) {
        judged.add(place);
        List<Compare.Difference> fresh = new ArrayList<>();
        for (Compare.Difference difference : differences) {
            Set<String> fields = difference.fields();
            List<Entry> covering = entries.stream().filter(entry -> entry.covers(place, difference, fields)).toList();
            Set<String> open = new HashSet<>(fields);
            boolean tooMany = false;
            for (Entry entry : covering) {
                open.removeAll(entry.fields);
                entry.seenFields.addAll(fields);
                tooMany |= entry.seen.merge(place, 1, Integer::sum) > (entry.count == null ? Integer.MAX_VALUE : entry.count);
            }
            if (covering.isEmpty() || !open.isEmpty() || tooMany) {
                fresh.add(difference);
            }
        }
        return new Verdict(fresh, differences.size() - fresh.size());
    }

    /** An entry for all tests can only be missed after every test and player that the file names was compared. */
    private boolean checked(Entry entry, boolean everything) {
        return entry.test == null || entry.player == null ? everything && unchecked().isEmpty() : judged.stream().anyMatch(entry::holdsFor);
    }

    /** Accepted differences that became fewer or are gone. */
    List<String> notes(boolean everything) {
        List<String> notes = new ArrayList<>();
        for (Entry entry : entries) {
            if (!checked(entry, everything)) {
                continue;
            }
            List<String> gone = entry.fields.stream().filter(field -> !entry.seenFields.contains(field)).toList();
            if (entry.most() == 0) {
                notes.add("no longer occurs: " + entry.text());
            } else if (entry.count != null && entry.most() < entry.count) {
                notes.add("occurs " + entry.most() + " instead of " + entry.count + " times: " + entry.text());
            }
            if (entry.most() > 0 && !gone.isEmpty()) {
                notes.add("no longer differs: " + String.join(", ", gone) + " in " + entry.packet);
            }
        }
        return notes;
    }

    /** What has entries of its own but was not compared. */
    Set<String> unchecked() {
        Set<String> tests = new TreeSet<>();
        entries.stream().filter(entry -> entry.test != null && judged.stream().noneMatch(entry::holdsFor)).forEach(entry -> tests.add(new Place(entry.test, entry.player).toString()));
        return tests;
    }

    void prune(boolean everything) {
        entries.removeIf(entry -> checked(entry, everything) && entry.most() == 0);
        for (Entry entry : entries) {
            if (checked(entry, everything)) {
                entry.count = entry.count == null ? null : (Integer) Math.min(entry.count, entry.most());
                entry.fields.retainAll(entry.seenFields);
            }
        }
    }

    /** Call after `judge`, which has counted what the entries cover. */
    void accept(Place place, List<Compare.Difference> fresh, String reason) {
        if (reason.isBlank()) {
            throw new UsageError("--accept needs a reason");
        }
        Map<List<Object>, Entry> added = new LinkedHashMap<>();
        for (Compare.Difference difference : fresh) {
            Set<String> open = difference.fields();
            boolean covered = false;
            for (Entry entry : entries) {
                if (entry.covers(place, difference, open)) {
                    covered = true;
                    open.removeAll(entry.fields);
                    entry.count = entry.count == null ? null : (Integer) Math.max(entry.count, entry.seen.get(place));
                }
            }
            if (!covered || !open.isEmpty()) {
                Entry entry = added.computeIfAbsent(Arrays.asList(difference.kind(), difference.packet(), difference.moved()), key ->
                        new Entry(place.test, place.player, difference.kind().word, difference.packet(), difference.moved(), 0, reason));
                entry.fields.addAll(open);
                entry.count++;
                entry.seen.put(place, entry.count);
                entry.seenFields.addAll(open);
            }
        }
        entries.addAll(added.values());
    }

    void save() throws IOException {
        JsonArray accepted = new JsonArray();
        for (Entry entry : entries) {
            JsonObject json = new JsonObject();
            json.addProperty("test", entry.test);
            json.addProperty("player", entry.player);
            json.addProperty("difference", entry.difference);
            json.addProperty("packet", entry.packet);
            json.addProperty("ticks", entry.ticks);
            if (!entry.fields.isEmpty()) {
                JsonArray fields = new JsonArray();
                entry.fields.forEach(fields::add);
                json.add("fields", fields);
            }
            json.addProperty("count", entry.count);
            json.addProperty("reason", entry.reason);
            json.asMap().values().removeIf(JsonElement::isJsonNull);
            accepted.add(json);
        }
        JsonObject whole = new JsonObject();
        whole.addProperty("about", ABOUT);
        whole.add("accepted", accepted);
        Files.writeString(file, Main.PRETTY.toJson(whole) + "\n");
    }
}
