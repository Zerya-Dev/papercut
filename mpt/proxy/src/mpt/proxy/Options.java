package mpt.proxy;

import com.google.gson.JsonObject;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** `--name value` options, `--flag` switches and the remaining words of a command line. */
final class Options {
    private final Map<String, String> values = new HashMap<>();
    private final List<String> words = new ArrayList<>();
    /** What follows `--`. */
    private List<String> rest = List.of();

    record Range(long from, long to) {
        boolean contains(long value) {
            return value >= from && value <= to;
        }
    }

    Options(String[] args, List<String> flags, List<String> options) {
        for (int i = 1; i < args.length; i++) {
            if (args[i].equals("--")) {
                rest = List.of(args).subList(i + 1, args.length);
                break;
            }
            if (!args[i].startsWith("--")) {
                words.add(args[i]);
                continue;
            }
            String name = args[i].substring(2);
            if (flags.contains(name)) {
                values.put(name, "");
            } else if (options.contains(name) && i + 1 < args.length) {
                values.put(name, args[++i]);
            } else {
                throw new UsageError((options.contains(name) ? "missing value for --" : "unknown option --") + name);
            }
        }
    }

    boolean has(String name) {
        return values.containsKey(name);
    }

    String get(String name, String fallback) {
        return values.getOrDefault(name, fallback);
    }

    int number(String name, int fallback) {
        try {
            return has(name) ? Integer.parseInt(values.get(name)) : fallback;
        } catch (NumberFormatException e) {
            throw new UsageError("--" + name + " needs a number");
        }
    }

    List<String> list(String name) {
        return has(name) ? Arrays.asList(values.get(name).split(",")) : List.of();
    }

    List<String> rest() {
        return rest;
    }

    String word(int index) {
        return index < words.size() ? words.get(index) : null;
    }

    int words() {
        return words.size();
    }

    private Range range(String name) {
        if (!has(name)) {
            return null;
        }
        String[] ends = values.get(name).split("\\.\\.", -1);
        try {
            long from = ends[0].isEmpty() ? Long.MIN_VALUE : Long.parseLong(ends[0]);
            long to = ends.length == 1 ? from : ends[1].isEmpty() ? Long.MAX_VALUE : Long.parseLong(ends[1]);
            return new Range(from, to);
        } catch (NumberFormatException e) {
            throw new UsageError("--" + name + " needs a number or a range such as 5..10");
        }
    }

    static final List<String> FILTERS = List.of("dir", "name", "not", "phase", "tick", "reset", "test", "ms", "grep");

    /** Which lines of this capture the filter options select. A reset or test that it does not have is an error. */
    Filter filter(Capture capture) throws IOException {
        Filter filter = filter();
        Range resets = range("reset");
        if (resets != null) {
            capture.requireReset(resets.from == Long.MIN_VALUE ? resets.to : resets.from);
        }
        return has("test") ? test(capture.reset(get("test", null)), filter) : filter;
    }

    /** What the server does for the reset itself, in tick 0, is no part of a test. */
    Filter test(int reset, Filter filter) {
        boolean ticks = has("tick") || reset == 0;
        return line -> line.reset() == reset && (ticks || line.tick() != null && line.tick() > 0) && filter.matches(line);
    }

    /** Which lines the filter options select. */
    Filter filter() {
        Direction direction = has("dir") ? Direction.of(get("dir", null)) : null;
        Pattern names = has("name") ? names("name") : null;
        Pattern hidden = has("not") ? names("not") : null;
        Range ticks = range("tick");
        Range resets = range("reset");
        Range millis = range("ms");
        String phase = get("phase", null);
        String grep = get("grep", null);
        boolean errors = has("errors");
        return line -> {
            JsonObject json = line.json();
            return (direction == null || line.text("dir").equals(direction.label))
                    && (names == null || names.matcher(line.text("name")).matches())
                    && (hidden == null || !hidden.matcher(line.text("name")).matches())
                    && (phase == null || line.text("phase").equals(phase))
                    && (ticks == null || line.tick() != null && ticks.contains(line.tick()))
                    && (resets == null || resets.contains(line.reset()))
                    && (millis == null || millis.contains(line.micros() / 1000))
                    && (!errors || json.has("error") || json.has("problem"))
                    && (grep == null || json.has("data") && (json.get("data").toString().contains(grep) || Text.top(json.get("data")).contains(grep)));
        };
    }

    private Pattern names(String option) {
        String alternatives = String.join("|", list(option).stream().map(name -> Pattern.quote(name).replace("*", "\\E.*\\Q")).toList());
        return Pattern.compile(alternatives);
    }

    interface Filter {
        boolean matches(Capture.Line line);
    }
}
