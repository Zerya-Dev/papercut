package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.io.IOException;
import java.io.PrintStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.function.IntFunction;
import java.util.stream.Stream;

/** Finds the packets in which two captures differ. */
final class Compare {
    private static final int DETAILS = 8;
    /** As many of them go into JSON. */
    private static final int LISTED = 100;
    private static final int NEAR = 5;
    private static final long MAX_TABLE = 40_000_000;

    /** Seen from A: what does B do differently? */
    enum Kind {
        MISSING("missing"), EXTRA("extra"), CHANGED("changed"), MOVED("moved");

        final String word;

        Kind(String word) {
            this.word = word;
        }
    }

    record Detail(String field, String text) {}

    /** `a` or `b` is null when only the other capture has the packet. `moved` is the number of ticks by which B is later. */
    record Difference(Kind kind, Normalizer.Event a, Normalizer.Event b, List<Detail> details, Long moved) {
        Normalizer.Event event() {
            return a != null ? a : b;
        }

        int order() {
            return event().number();
        }

        /** `s>c swing_animation player:Alex`: entities belong to the name, places and chunks do not. */
        String packet() {
            String[] stream = event().stream().split(" ", 3);
            return event().dir() + " " + event().name() + (stream.length == 3 && stream[1].equals("entity") ? " " + stream[2] : "");
        }

        /** The names of the changed fields, without positions and numbers, in a new set. */
        Set<String> fields() {
            Set<String> fields = new TreeSet<>();
            details.forEach(detail -> fields.add(detail.field.startsWith("/") ? detail.field.replaceFirst("^(/[^/.]*).*", "$1")
                    : detail.field.replaceAll("\\[\\d+]", "[]").replaceAll("\\.-?\\d+(?=\\.|\\[|$)", ".*")));
            return fields;
        }
    }

    /** `outside` holds the packets of the same reset that the filter left out. */
    record Side(Capture capture, List<Normalizer.Event> events, List<Normalizer.Event> outside, Map<Rule, Integer> leftOut, boolean ticks, int packets, int errors) {}

    record Result(Side a, Side b, List<Difference> differences, int equal) {}

    /** `reset` is null when the filter does not stay within one reset. */
    record Choice(Capture capture, Integer reset, Options.Filter filter) {}

    private Compare() {}

    static Result run(Choice a, Choice b, Set<Rule> rules, boolean ignoreTicks) throws IOException {
        Side left = load(a, rules);
        Side right = load(b, rules);
        boolean ticks = !ignoreTicks && left.ticks && right.ticks;
        Map<String, List<Normalizer.Event>> streamsA = streams(left.events);
        Map<String, List<Normalizer.Event>> streamsB = streams(right.events);
        Set<String> names = new LinkedHashSet<>(streamsA.keySet());
        names.addAll(streamsB.keySet());
        List<Difference> differences = new ArrayList<>();
        int equal = 0;
        for (String name : names) {
            equal += stream(streamsA.getOrDefault(name, List.of()), streamsB.getOrDefault(name, List.of()), ticks, differences);
        }
        if (ticks) {
            differences = moves(differences, left.outside, right.outside);
        }
        differences.sort((x, y) -> Integer.compare(x.order(), y.order()));
        return new Result(left, right, differences, equal);
    }

    private static Side load(Choice choice, Set<Rule> rules) throws IOException {
        Options.Filter filter = choice.filter;
        List<Normalizer.Event> events = new ArrayList<>();
        List<Normalizer.Event> outside = new ArrayList<>();
        boolean[] near = {false};
        Normalizer normalizer = new Normalizer(rules, filter, event -> {
            if (event.wanted()) {
                events.add(event);
            } else if (near[0] && event.tick() != null) {
                outside.add(event);
            }
        });
        int[] packets = {0, 0};
        boolean[] ticks = {false};
        choice.capture.read(line -> {
            near[0] = choice.reset != null && line.reset() == choice.reset;
            ticks[0] |= line.tick() != null && filter.matches(line);
            if (line.json().has("error") || line.json().has("problem")) {
                packets[1]++;
            }
            if (line.isPacket()) {
                packets[0] += filter.matches(line) ? 1 : 0;
                normalizer.add(line);
            }
            return true;
        });
        return new Side(choice.capture, events, outside, normalizer.leftOut(), ticks[0], packets[0], packets[1]);
    }

    private static Map<String, List<Normalizer.Event>> streams(List<Normalizer.Event> events) {
        Map<String, List<Normalizer.Event>> streams = new LinkedHashMap<>();
        events.forEach(event -> streams.computeIfAbsent(event.stream(), key -> new ArrayList<>()).add(event));
        return streams;
    }

    /** Returns the number of equal packets. */
    private static int stream(List<Normalizer.Event> a, List<Normalizer.Event> b, boolean ticks, List<Difference> out) {
        String[] keysA = a.stream().map(Normalizer.Event::key).toArray(String[]::new);
        String[] keysB = b.stream().map(Normalizer.Event::key).toArray(String[]::new);
        int start = 0;
        int endA = a.size();
        int endB = b.size();
        int equal = 0;
        while (start < endA && start < endB && keysA[start].equals(keysB[start])) {
            equal += pair(a.get(start), b.get(start), ticks, out);
            start++;
        }
        while (endA > start && endB > start && keysA[endA - 1].equals(keysB[endB - 1])) {
            endA--;
            endB--;
            equal += pair(a.get(endA), b.get(endB), ticks, out);
        }
        int[][] table = table(keysA, keysB, start, endA, endB);
        int i = start;
        int j = start;
        List<Normalizer.Event> onlyA = new ArrayList<>();
        List<Normalizer.Event> onlyB = new ArrayList<>();
        while (i < endA || j < endB) {
            if (i < endA && j < endB && keysA[i].equals(keysB[j])) {
                gap(onlyA, onlyB, ticks, out);
                equal += pair(a.get(i++), b.get(j++), ticks, out);
            } else if (j == endB || i < endA && (table == null ? i <= j : table[i + 1 - start][j - start] >= table[i - start][j + 1 - start])) {
                onlyA.add(a.get(i++));
            } else {
                onlyB.add(b.get(j++));
            }
        }
        gap(onlyA, onlyB, ticks, out);
        return equal;
    }

    /** Lengths of the longest common subsequences, or null when the streams are too long to compute them. */
    private static int[][] table(String[] a, String[] b, int start, int endA, int endB) {
        int rows = endA - start;
        int columns = endB - start;
        if ((long) rows * columns > MAX_TABLE) {
            return null;
        }
        int[][] table = new int[rows + 1][columns + 1];
        for (int i = rows - 1; i >= 0; i--) {
            for (int j = columns - 1; j >= 0; j--) {
                table[i][j] = a[start + i].equals(b[start + j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
            }
        }
        return table;
    }

    private static int pair(Normalizer.Event a, Normalizer.Event b, boolean ticks, List<Difference> out) {
        if (ticks && a.dir().equals(Direction.TO_CLIENT.label) && !Objects.equals(a.tick(), b.tick())) {
            out.add(moved(a, b));
            return 0;
        }
        return 1;
    }

    private static Difference moved(Normalizer.Event a, Normalizer.Event b) {
        return new Difference(Kind.MOVED, a, b, List.of(), a.tick() == null || b.tick() == null ? null : b.tick() - a.tick());
    }

    /**
     * A packet that only A has and an equal one that only B has are one packet that moved. The other one may also lie outside
     * the chosen ticks.
     */
    private static List<Difference> moves(List<Difference> differences, List<Normalizer.Event> outsideA, List<Normalizer.Event> outsideB) {
        Map<String, List<Normalizer.Event>> spareA = byContent(outsideA);
        Map<String, List<Normalizer.Event>> spareB = byContent(outsideB);
        // What both have outside the chosen ticks cannot stand for something inside them.
        spareA.forEach((content, events) -> {
            List<Normalizer.Event> others = spareB.getOrDefault(content, List.of());
            for (int both = Math.min(events.size(), others.size()); both > 0; both--) {
                events.removeFirst();
                others.removeFirst();
            }
        });
        Map<String, List<Normalizer.Event>> extra = byContent(differences.stream().filter(each -> each.kind == Kind.EXTRA).map(Difference::b).toList());
        List<Difference> out = new ArrayList<>();
        for (Difference difference : differences) {
            if (difference.kind == Kind.MISSING) {
                Normalizer.Event b = nearest(difference.a, extra);
                b = b != null ? b : near(difference.a, nearest(difference.a, spareB));
                out.add(b == null ? difference : moved(difference.a, b));
            } else if (difference.kind != Kind.EXTRA) {
                out.add(difference);
            }
        }
        extra.values().forEach(events -> events.forEach(b -> {
            Normalizer.Event a = near(b, nearest(b, spareA));
            out.add(a == null ? new Difference(Kind.EXTRA, null, b, List.of(), null) : moved(a, b));
        }));
        return out;
    }

    /** Far outside the chosen ticks an equal packet is more likely another one. */
    private static Normalizer.Event near(Normalizer.Event event, Normalizer.Event other) {
        return other == null || Math.abs(other.tick() - event.tick()) > NEAR ? null : other;
    }

    private static String content(Normalizer.Event event) {
        return event.stream() + "\n" + event.dir() + event.key();
    }

    private static Map<String, List<Normalizer.Event>> byContent(List<Normalizer.Event> events) {
        Map<String, List<Normalizer.Event>> found = new HashMap<>();
        events.forEach(event -> found.computeIfAbsent(content(event), key -> new ArrayList<>()).add(event));
        return found;
    }

    /** Takes the equal event with the nearest tick out of `among`. */
    private static Normalizer.Event nearest(Normalizer.Event event, Map<String, List<Normalizer.Event>> among) {
        List<Normalizer.Event> equal = among.getOrDefault(content(event), List.of());
        if (event.tick() == null) {
            return null;
        }
        Normalizer.Event nearest = equal.stream().filter(each -> each.tick() != null)
                .min(Comparator.comparingLong(each -> Math.abs(each.tick() - event.tick()))).orElse(null);
        // By identity, because two events may be equal in all fields.
        for (int i = 0; i < equal.size(); i++) {
            if (equal.get(i) == nearest) {
                equal.remove(i);
                break;
            }
        }
        return nearest;
    }

    /** Between two equal packets, packets of the same type are shown as one that changed. */
    private static void gap(List<Normalizer.Event> onlyA, List<Normalizer.Event> onlyB, boolean ticks, List<Difference> out) {
        for (Normalizer.Event a : onlyA) {
            Normalizer.Event b = onlyB.stream().filter(each -> each.name().equals(a.name())).findFirst().orElse(null);
            onlyB.remove(b);
            out.add(b == null ? new Difference(Kind.MISSING, a, null, List.of(), null) : new Difference(Kind.CHANGED, a, b, details(a, b, ticks), null));
        }
        onlyB.forEach(b -> out.add(new Difference(Kind.EXTRA, null, b, List.of(), null)));
        onlyA.clear();
        onlyB.clear();
    }

    private static List<Detail> details(Normalizer.Event a, Normalizer.Event b, boolean ticks) {
        List<Detail> out = new ArrayList<>();
        if (ticks && a.dir().equals(Direction.TO_CLIENT.label) && !Objects.equals(a.tick(), b.tick())) {
            out.add(new Detail("tick", "tick: " + a.tick() + " -> " + b.tick()));
        }
        JsonArray pos = a.data() instanceof JsonObject object && object.get("pos") instanceof JsonArray array ? array : null;
        diff("", a.data(), b.data(), pos == null || pos.size() != 2 ? null : new int[] {pos.get(0).getAsInt() * 16, pos.get(1).getAsInt() * 16},
                null, out);
        return out;
    }

    private static void diff(String path, JsonElement a, JsonElement b, int[] corner, Integer section, List<Detail> out) {
        if (Objects.equals(a, b)) {
            return;
        }
        if (Runs.is(a) && Runs.is(b)) {
            List<JsonElement> before = Runs.decode(a.getAsJsonObject());
            List<JsonElement> after = Runs.decode(b.getAsJsonObject());
            if (before.size() == after.size()) {
                IntFunction<String> place = place(before.size(), corner, section);
                for (int i = 0; i < before.size(); i++) {
                    if (!before.get(i).equals(after.get(i))) {
                        out.add(new Detail(path, path + " at " + place.apply(i) + ": " + Text.brief(before.get(i)) + " -> " + Text.brief(after.get(i))));
                    }
                }
                return;
            }
        }
        if (a instanceof JsonObject before && b instanceof JsonObject after) {
            Integer y = before.has("y") && before.has("blocks") ? (Integer) before.get("y").getAsInt() : section;
            Set<String> fields = new LinkedHashSet<>(before.keySet());
            fields.addAll(after.keySet());
            for (String field : fields) {
                Integer inner = path.startsWith("light") && field.matches("-?\\d+") ? (Integer) Integer.parseInt(field) : y;
                diff(path.isEmpty() ? field : path + "." + field, before.get(field), after.get(field), corner, inner, out);
            }
            return;
        }
        if (a instanceof JsonArray before && b instanceof JsonArray after && before.size() == after.size()) {
            for (int i = 0; i < before.size(); i++) {
                diff(path + "[" + i + "]", before.get(i), after.get(i), corner, section, out);
            }
            return;
        }
        // 1 and "1" read the same without their quotes.
        boolean alike = a != null && b != null && Text.brief(a).equals(Text.brief(b));
        Function<JsonElement, String> show = value -> value == null ? "absent" : Text.cut(alike ? value.toString() : Text.brief(value), 200);
        String field = path.isEmpty() ? "content" : path;
        out.add(new Detail(field, field + ": " + show.apply(a) + " -> " + show.apply(b)));
    }

    private static IntFunction<String> place(int size, int[] corner, Integer section) {
        if (corner == null) {
            return i -> "[" + i + "]";
        }
        return switch (size) {
            case 256 -> i -> (corner[0] + (i & 15)) + " " + (corner[1] + (i >> 4));
            case 64 -> i -> cell(corner, section, (i & 3) * 4, (i >> 4) * 4, (i >> 2 & 3) * 4);
            case 4096 -> i -> cell(corner, section, i & 15, i >> 8, i >> 4 & 15);
            default -> i -> "[" + i + "]";
        };
    }

    private static String cell(int[] corner, Integer section, int x, int y, int z) {
        return (corner[0] + x) + " " + ((section == null ? 0 : section * 16) + y) + " " + (corner[1] + z);
    }

    /** The same difference at many places, such as in every chunk, is one group. */
    private static List<List<Difference>> groups(List<Difference> differences, boolean each) {
        Map<Object, List<Difference>> groups = new LinkedHashMap<>();
        for (Difference difference : differences) {
            Normalizer.Event only = difference.a == null ? difference.b : difference.a;
            JsonElement content = only.data();
            if (content instanceof JsonObject object && object.has("pos")) {
                content = object.deepCopy();
                content.getAsJsonObject().remove("pos");
            }
            boolean changed = difference.a != null && difference.b != null;
            Object key = each ? difference
                    : difference.kind == Kind.MOVED ? List.of(difference.kind, only.dir(), only.name(), String.valueOf(difference.moved))
                    : List.of(difference.kind, only.dir(), only.name(), String.valueOf(only.tick()), changed ? difference.details : content);
            groups.computeIfAbsent(key, ignored -> new ArrayList<>()).add(difference);
        }
        return List.copyOf(groups.values());
    }

    /** Every difference, for programs. Seen from A, like the printed ones. */
    static JsonObject json(Result result, Set<Rule> rules) {
        JsonObject out = new JsonObject();
        out.add("a", json(result.a));
        out.add("b", json(result.b));
        out.addProperty("ticks", result.a.ticks && result.b.ticks);
        out.addProperty("equal", result.equal);
        JsonArray applied = new JsonArray();
        rules.forEach(rule -> applied.add(rule.label()));
        out.add("rules", applied);
        JsonArray differences = new JsonArray();
        for (Difference difference : result.differences) {
            JsonObject each = new JsonObject();
            each.addProperty("kind", difference.kind.word);
            each.add("a", json(difference.a));
            each.add("b", json(difference.b));
            if (difference.moved != null) {
                each.addProperty("moved", difference.moved);
            }
            JsonArray details = new JsonArray();
            difference.details.stream().limit(LISTED).forEach(detail -> details.add(detail.text));
            each.add("details", details);
            each.addProperty("more", Math.max(0, difference.details.size() - LISTED));
            differences.add(each);
        }
        out.add("differences", differences);
        return out;
    }

    private static JsonObject json(Side side) {
        JsonObject out = new JsonObject();
        out.addProperty("capture", side.capture.name());
        out.addProperty("packets", side.packets);
        out.addProperty("errors", side.errors);
        JsonObject leftOut = new JsonObject();
        side.leftOut.forEach((rule, dropped) -> leftOut.addProperty(rule.label(), dropped));
        out.add("leftOut", leftOut);
        return out;
    }

    private static JsonObject json(Normalizer.Event event) {
        if (event == null) {
            return null;
        }
        JsonObject out = new JsonObject();
        out.addProperty("n", event.number());
        if (event.tick() != null) {
            out.addProperty("tick", event.tick());
        }
        out.addProperty("dir", event.dir());
        out.addProperty("name", event.name());
        out.addProperty("text", Text.cut(Text.top(event.data()), Main.WIDTH));
        return out;
    }

    static void print(Result result, Set<Rule> rules, int limit, boolean each, PrintStream out) {
        for (Side side : List.of(result.a, result.b)) {
            if (side.errors > 0) {
                out.println("warning: " + side.capture.name() + " has " + side.errors + " packets or problems that could not be decoded");
            }
        }
        print(result.a.capture, result.b.capture, result.differences, limit, each, out);
        out.println(total(result.differences) + ", " + result.equal + " packets equal" + (result.a.ticks && result.b.ticks ? "" : ", ticks not compared"));
        for (Side side : List.of(result.a, result.b)) {
            StringBuilder left = new StringBuilder();
            side.leftOut.forEach((rule, dropped) -> left.append(' ').append(rule.label()).append('=').append(dropped));
            out.println((side == result.a ? "A " : "B ") + side.capture.name() + ": " + side.packets + " packets, left out:"
                    + (left.isEmpty() ? " none" : left));
        }
        out.println("rules: " + (rules.isEmpty() ? "none" : String.join(" ", rules.stream().map(Rule::label).toList())));
    }

    static void print(Capture a, Capture b, List<Difference> differences, int limit, boolean each, PrintStream out) {
        List<List<Difference>> groups = groups(differences, each);
        int shown = 0;
        for (List<Difference> group : groups) {
            if (shown++ == limit) {
                out.println("… " + (groups.size() - limit) + " more, use --limit");
                break;
            }
            Difference difference = group.getFirst();
            String more = group.size() == 1 ? "" : " (and " + (group.size() - 1) + " more like it)";
            Normalizer.Event event = difference.event();
            String where = event.dir() + " " + event.name() + (event.stream().contains(" ") ? place(event) : "");
            String numbers = (difference.a == null ? "" : " A n=" + difference.a.number()) + (difference.b == null ? "" : " B n=" + difference.b.number());
            String tick = event.tick() == null ? "" : " tick " + event.tick();
            String what = switch (difference.kind) {
                case MISSING -> "only in A: ";
                case EXTRA -> "only in B: ";
                case CHANGED -> "";
                case MOVED -> "moved " + (difference.moved == null ? "out of the ticks" : difference.moved == 0 ? "within its tick"
                        : Math.abs(difference.moved) + (Math.abs(difference.moved) == 1 ? " tick " : " ticks ") + (difference.moved > 0 ? "later" : "earlier"))
                        + " in B: ";
            };
            boolean alone = difference.a == null || difference.b == null;
            out.println(shown + ". " + what + where + tick + numbers + more + (alone ? ": " + Text.cut(Text.brief(event.data()), 200) : ""));
            difference.details.stream().limit(DETAILS).forEach(detail -> out.println("     " + detail.text));
            if (difference.details.size() > DETAILS) {
                out.println("     … " + (difference.details.size() - DETAILS) + " more in this packet");
            }
            out.println("     " + String.join("; ", Stream.of(show(a, difference.a), show(b, difference.b)).filter(Objects::nonNull).toList()));
        }
    }

    private static String show(Capture capture, Normalizer.Event event) {
        return event == null ? null : "just proxy show " + capture.name() + " " + event.number();
    }

    static String total(List<Difference> differences) {
        if (differences.isEmpty()) {
            return "no difference";
        }
        List<String> kinds = Arrays.stream(Kind.values()).map(kind -> Map.entry(kind, differences.stream().filter(each -> each.kind == kind).count()))
                .filter(entry -> entry.getValue() > 0).map(entry -> entry.getValue() + " " + entry.getKey().word).toList();
        return (differences.size() == 1 ? "1 difference" : differences.size() + " differences") + ", " + String.join(", ", kinds);
    }

    private static String place(Normalizer.Event event) {
        String[] parts = event.stream().split(" ", 3);
        return parts.length == 3 ? " " + parts[2] : "";
    }
}
