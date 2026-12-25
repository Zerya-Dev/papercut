package mpt.proxy;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.IntStream;

public final class Main {
    static final Gson GSON = new GsonBuilder().serializeNulls().disableHtmlEscaping().create();
    static final Gson PRETTY = new GsonBuilder().serializeNulls().disableHtmlEscaping().setPrettyPrinting().create();
    private static final DateTimeFormatter STARTED = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZoneId.systemDefault());
    private static final int LIMIT = 50;
    static final int WIDTH = 200;
    private static final long FOLLOW_MILLIS = 50;

    // Mojang's start-up replaces System.out with a logger.
    static final PrintStream OUT = new PrintStream(new FileOutputStream(FileDescriptor.out), true, StandardCharsets.UTF_8);

    private static final String HELP = """
            See, save and compare the packets between a Minecraft client and a server in offline mode.

            record <host:port> [name]     forward clients to that server and save what passes; default name: the time
                --listen PORT             default: a free port, printed as the first line
                --ready FILE              write the port to FILE once clients can connect
                --once                    stop after the first client that played
                --live                    print the packets as they pass, the filters below apply
            explore <file> [--name NAME]  run scenes of MPT and save what passes, for example
                                            explore mpt/tests/redstone.test.ts -t "a lever" -e papercut-recorded --name before
                                          saves papercut-before. Other options are those of `just mpt explore`
            wrap <name> -- <command>      start a server of MPT and save what passes; an older capture of that name is kept
                                          under the time of its recording
            captures [capture]            all captures, or the tests of one
            list [capture]                one line per packet, the first 50 (--limit N, --width N, --json)
                --brief                   with --json: the tick and the content as printed, instead of all fields
            live [capture]                like list for a capture that is still being recorded, until it ends
            show [capture] <n>            one packet in full (--hex adds its raw bytes)
            count [capture]               packets and bytes by type
            compare <a> <b>               packets in which two captures differ; exit code 1 if there are any, 2 if it cannot compare
                --rules                   what a comparison ignores and why
                --keep RULE,RULE          do not apply these rules, for example --keep texts for the structure of texts
                --strict                  apply no rule
                --ignore-ticks            do not compare the tick of each packet
                --each                    do not group the same difference at several places
                --json                    one object with every difference, for other programs
                --baseline FILE           compare joining and each test, or only the chosen one; exit code 1 only for differences
                                          that FILE does not accept. Accepted ones that are gone or fewer are listed
                --accept WHY              with --baseline: write the new differences to FILE with this reason
                --prune                   with --baseline: remove from FILE what is gone
                                          Edit FILE by hand to let an entry hold for more: without its test, player or count
                                          it holds for all of them
            decode [capture]              decode the raw bytes again, for example with a newer decoder

            filters: --dir c>s|s>c  --name block_update,set_*  --not move_*  --phase play  --tick 5..10  --ms 0..2000
                     --test NAME  --reset 2  --grep TEXT (in the content, as printed or as JSON)  --errors
                     --player NAME (the connection of that player, when a capture has several)
            --test takes a name or a unique part of it, and leaves out tick 0, in which the server empties the world.
            --test joining is everything before the first test. --reset N is all that follows the Nth reset.
            Ticks need a server that sends mpt:tick, such as one with MPT's driver.
            A capture is a name, a name with a connection such as join/2, or a path. Without one the newest is used.
            compare also takes join@2 or join@lever: what follows the 2nd reset, or the test with that name.
            Captures hold Mojang data. They stay in .mpt/captures, which git ignores; never commit them.
            """;

    public static void main(String[] args) {
        int code;
        try {
            code = run(args);
        } catch (UsageError e) {
            System.err.println("error: " + e.getMessage());
            code = 2;
        } catch (IOException e) {
            System.err.println("error: " + e);
            code = 2;
        }
        OUT.flush();
        System.exit(code);
    }

    private static int run(String[] args) throws IOException {
        List<String> own = List.of(args).contains("--") ? List.of(args).subList(0, List.of(args).indexOf("--")) : List.of(args);
        if (own.contains("--help")) {
            OUT.print(HELP);
            return 0;
        }
        List<String> flags = List.of("live", "once", "json", "hex", "rules", "strict", "ignore-ticks", "each", "errors", "prune", "brief");
        List<String> options = new ArrayList<>(Options.FILTERS);
        options.addAll(List.of("listen", "ready", "limit", "width", "keep", "baseline", "accept", "player"));
        Options given = new Options(args, flags, options);
        return switch (args.length == 0 ? "help" : args[0]) {
            case "record" -> Recorder.record(given);
            case "wrap" -> Recorder.wrap(given);
            case "captures" -> captures(given);
            case "list" -> list(given);
            case "live" -> live(given);
            case "show" -> show(given);
            case "count" -> count(given);
            case "compare" -> compare(given);
            case "decode" -> decode(given);
            case "gateway" -> Gateway.run();
            case "help", "--help" -> {
                OUT.print(HELP);
                yield 0;
            }
            default -> throw new UsageError("unknown command " + args[0] + ", see help");
        };
    }

    // ---- questions about a capture

    /** The only connection of this capture, or the one of the chosen player. */
    private static Capture find(Options options, String word) throws IOException {
        String player = options.get("player", null);
        if (player == null || word == null) {
            return Capture.find(word);
        }
        for (Capture capture : Capture.findAll(word)) {
            if (player.equals(capture.player())) {
                return capture;
            }
        }
        throw new UsageError("the capture " + word + " has no player " + player);
    }

    private static int list(Options options) throws IOException {
        Capture capture = find(options, options.word(0));
        Options.Filter filter = options.filter(capture);
        int limit = options.number("limit", LIMIT);
        int width = options.number("width", WIDTH);
        int[] matched = {0};
        boolean brief = options.has("json") && options.has("brief");
        if (!options.has("json")) {
            OUT.println(Text.COLUMNS);
        }
        capture.read(line -> {
            if (line.json().has("dir") && filter.matches(line) && matched[0]++ < limit) {
                String tick = line.tick() == null ? "" : line.tick().toString();
                OUT.println(brief ? GSON.toJson(Text.brief(line, width)) : options.has("json") ? GSON.toJson(line.json()) : Text.line(line.json(), tick, width));
            }
            return true;
        });
        if (matched[0] > limit && !options.has("json")) {
            OUT.println("… " + (matched[0] - limit) + " more, use --limit or a filter");
        }
        return 0;
    }

    private static int live(Options options) throws IOException {
        Capture capture = Capture.find(options.word(0));
        Options.Filter filter = options.filter(capture);
        OUT.println(Text.COLUMNS);
        StringBuilder partial = new StringBuilder();
        try (BufferedReader in = Files.newBufferedReader(capture.lines())) {
            char[] buffer = new char[1 << 16];
            while (true) {
                int count = in.read(buffer);
                if (count < 0) {
                    try {
                        Thread.sleep(FOLLOW_MILLIS);
                    } catch (InterruptedException e) {
                        return 0;
                    }
                    continue;
                }
                partial.append(buffer, 0, count);
                int start = 0;
                for (int end; (end = partial.indexOf("\n", start)) >= 0; start = end + 1) {
                    JsonObject line = JsonParser.parseString(partial.substring(start, end)).getAsJsonObject();
                    if (line.has("end")) {
                        OUT.println("ended: " + summary(line));
                        return 0;
                    }
                    if (line.has("dir") && filter.matches(new Capture.Line(line, null, 0))) {
                        OUT.println(Text.line(line, "", options.number("width", WIDTH)));
                    }
                }
                partial.delete(0, start);
            }
        }
    }

    private static int show(Options options) throws IOException {
        String last = options.words() == 0 ? "" : options.word(options.words() - 1);
        if (options.words() > 2 || !last.matches("\\d{1,9}")) {
            throw new UsageError("show needs the number of a packet, the first column of list, such as: show vanilla 54");
        }
        int number = Integer.parseInt(last);
        Capture capture = Capture.find(options.words() == 1 ? null : options.word(0));
        Capture.Line[] found = {null};
        capture.read(line -> {
            if (line.isPacket() && line.number() == number) {
                found[0] = line;
            }
            return found[0] == null;
        });
        if (found[0] == null) {
            throw new UsageError(capture.name() + " has no packet " + number);
        }
        JsonObject line = found[0].json();
        if (found[0].tick() != null) {
            line.addProperty("tick", found[0].tick());
        }
        if (options.has("hex")) {
            line.addProperty("hex", HexFormat.of().formatHex(raw(capture, line)));
        }
        OUT.println(PRETTY.toJson(line));
        return 0;
    }

    /** The packet as it was before compression, with its id. */
    private static byte[] raw(Capture capture, JsonObject line) throws IOException {
        byte[] wire = RawLog.slice(capture.raw(), Direction.of(line.get("dir").getAsString()), line.get("at").getAsLong(), line.get("wire").getAsInt());
        try {
            return Frames.unwrap(wire, line.get("compressed").getAsBoolean());
        } catch (Frames.BadFrame e) {
            return wire;
        }
    }

    private static int count(Options options) throws IOException {
        Capture capture = find(options, options.word(0));
        Options.Filter filter = options.filter(capture);
        record Total(int[] packets, long[] bytes, int[] errors) {}
        Map<String, Total> totals = new TreeMap<>();
        Total all = new Total(new int[1], new long[1], new int[1]);
        capture.read(line -> {
            if (line.isPacket() && filter.matches(line)) {
                String key = line.text("dir") + " " + (line.text("phase").equals("play") ? "" : line.text("phase") + "/") + line.text("name");
                for (Total total : List.of(all, totals.computeIfAbsent(key, name -> new Total(new int[1], new long[1], new int[1])))) {
                    total.packets[0]++;
                    total.bytes[0] += line.json().get("wire").getAsInt();
                    total.errors[0] += line.json().has("error") ? 1 : 0;
                }
            }
            return true;
        });
        OUT.printf("%8s %10s %7s  %s%n", "packets", "bytes", "errors", "type (bytes as sent, after compression)");
        totals.entrySet().stream().sorted((a, b) -> Long.compare(b.getValue().bytes[0], a.getValue().bytes[0]))
                .forEach(entry -> total(entry.getValue().packets[0], entry.getValue().bytes[0], entry.getValue().errors[0], entry.getKey()));
        total(all.packets[0], all.bytes[0], all.errors[0], "total");
        return 0;
    }

    private static void total(int packets, long bytes, int errors, String name) {
        OUT.printf("%8d %10d %7s  %s%n", packets, bytes, errors == 0 ? "" : errors, name);
    }

    private static int compare(Options options) throws IOException {
        if (options.has("rules")) {
            for (Rule rule : Rule.values()) {
                OUT.printf("%-14s %s%n", rule.label(), rule.description);
            }
            OUT.println("always         maps and sets are compared without order: Mojang's classes read them into hash collections");
            return 0;
        }
        if (options.words() != 2) {
            throw new UsageError("compare needs two captures, such as: compare vanilla papercut");
        }
        Set<Rule> rules = options.has("strict") ? EnumSet.noneOf(Rule.class) : EnumSet.allOf(Rule.class);
        options.list("keep").forEach(label -> rules.remove(Rule.of(label)));
        if (options.has("baseline")) {
            return judge(options, rules);
        }
        if (options.has("accept") || options.has("prune")) {
            throw new UsageError("--accept and --prune need the file of --baseline");
        }
        Compare.Result result = Compare.run(chosen(options, 0), chosen(options, 1), rules, options.has("ignore-ticks"));
        if (options.has("json")) {
            OUT.println(GSON.toJson(Compare.json(result, rules)));
        } else {
            Compare.print(result, rules, options.number("limit", 20), options.has("each"), OUT);
        }
        return result.differences().isEmpty() ? 0 : 1;
    }

    /** `name@2` is what follows the second reset, `name@lever` the test with that name. */
    private static Compare.Choice chosen(Options options, int word) throws IOException {
        String[] parts = options.word(word).split("@", 2);
        Capture capture = find(options, parts[0]);
        if (parts.length == 1) {
            return chosen(options, capture);
        }
        if (!parts[1].matches("\\d{1,9}")) {
            int reset = capture.reset(parts[1]);
            return new Compare.Choice(capture, reset, options.test(reset, options.filter(capture)));
        }
        int reset = Integer.parseInt(parts[1]);
        capture.requireReset(reset);
        Options.Filter filter = options.filter(capture);
        return new Compare.Choice(capture, reset, line -> line.reset() == reset && filter.matches(line));
    }

    private static Compare.Choice chosen(Options options, Capture capture) throws IOException {
        String reset = options.get("reset", "");
        Integer only = options.has("test") ? (Integer) capture.reset(options.get("test", null))
                : reset.matches("\\d{1,9}") ? (Integer) Integer.parseInt(reset) : null;
        return new Compare.Choice(capture, only, options.filter(capture));
    }

    /** One test of a comparison, in both captures. */
    private record Pair(Baseline.Place place, Compare.Choice a, Compare.Choice b) {}

    /** Compares test by test. Fails when one has a difference that the baseline does not accept. */
    private static int judge(Options options, Set<Rule> rules) throws IOException {
        boolean accept = options.has("accept");
        Path file = Path.of(options.get("baseline", null));
        Baseline baseline = Baseline.load(file, accept);
        List<String> absent = new ArrayList<>();
        List<Pair> pairs = pairs(options, absent);
        int failed = 0;
        for (Pair pair : pairs) {
            Compare.Result result = Compare.run(pair.a, pair.b, rules, options.has("ignore-ticks"));
            Baseline.Verdict verdict = baseline.judge(pair.place, result.differences());
            if (accept) {
                baseline.accept(pair.place, verdict.fresh(), options.get("accept", null));
            }
            boolean pass = accept || verdict.fresh().isEmpty();
            failed += pass ? 0 : 1;
            OUT.println((pass ? "pass  " : "FAIL  ") + pair.place + ": " + result.equal() + " packets equal, " + verdict.accepted() + " differences accepted"
                    + (verdict.fresh().isEmpty() ? "" : ", " + verdict.fresh().size() + (accept ? " accepted now" : " new")));
            if (!pass) {
                Compare.print(pair.a.capture(), pair.b.capture(), verdict.fresh(), options.number("limit", 20), options.has("each"), OUT);
            }
        }
        for (String test : absent) {
            OUT.println("FAIL  " + test);
        }
        boolean everything = !options.has("test") && !options.has("reset") && !options.word(0).contains("@") && !options.word(1).contains("@");
        baseline.notes(everything).forEach(note -> OUT.println("note  accepted, but " + note));
        if (everything && !baseline.unchecked().isEmpty()) {
            OUT.println("note  not compared here, although the baseline has entries for it: " + String.join("; ", baseline.unchecked()));
        }
        if (options.has("prune")) {
            baseline.prune(everything);
        }
        if (accept || options.has("prune")) {
            baseline.save();
            OUT.println("wrote " + file);
        }
        failed += absent.size();
        OUT.println(failed == 0 ? "pass: " + pairs.size() + " compared" : "FAIL: " + failed + " of " + (pairs.size() + absent.size()));
        return failed == 0 ? 0 : 1;
    }

    /** The chosen test, or else joining and every test of the first capture, for each player. */
    private static List<Pair> pairs(Options options, List<String> absent) throws IOException {
        if (options.word(0).contains("@") || options.word(1).contains("@")) {
            Compare.Choice a = chosen(options, 0);
            return List.of(new Pair(place(a), a, chosen(options, 1)));
        }
        List<Capture> right = Capture.findAll(options.word(1));
        Map<String, Capture> players = new HashMap<>();
        for (Capture b : right) {
            players.put(b.player(), b);
        }
        List<Pair> pairs = new ArrayList<>();
        List<Capture> left = Capture.findAll(options.word(0));
        for (Capture a : left) {
            Capture b = left.size() == 1 && right.size() == 1 ? right.getFirst() : players.get(a.player());
            if (b == null) {
                absent.add(a.player() + " played in " + a.name() + " but not in " + options.word(1));
            } else if (options.has("reset") || options.has("test")) {
                Compare.Choice choice = chosen(options, a);
                pairs.add(new Pair(place(choice), choice, chosen(options, b)));
            } else {
                pairs(options, a, b, pairs, absent);
            }
        }
        return pairs;
    }

    private static void pairs(Options options, Capture a, Capture b, List<Pair> pairs, List<String> absent) throws IOException {
        List<String> testsA = a.tests();
        List<String> testsB = b.tests();
        Set<String> done = new HashSet<>();
        for (int reset = 0; reset < testsA.size(); reset++) {
            String test = key(testsA, reset);
            if (!done.add(test)) {
                continue;
            }
            int other = testsA.get(reset) == null ? reset : testsB.indexOf(test);
            if (other < 0 || other >= testsB.size()) {
                absent.add(test + ": " + b.name() + " does not have it");
                continue;
            }
            pairs.add(new Pair(new Baseline.Place(test, a.player()), new Compare.Choice(a, reset, options.test(reset, options.filter())),
                    new Compare.Choice(b, other, options.test(other, options.filter()))));
        }
    }

    private static Baseline.Place place(Compare.Choice choice) throws IOException {
        if (choice.reset() == null) {
            throw new UsageError("a baseline needs one reset at a time, or none to compare every test");
        }
        return new Baseline.Place(key(choice.capture().tests(), choice.reset()), choice.capture().player());
    }

    private static String key(List<String> tests, int reset) {
        return tests.get(reset) == null ? "reset " + reset : tests.get(reset);
    }

    private static int captures(Options options) throws IOException {
        if (options.words() > 0) {
            Capture capture = Capture.find(options.word(0));
            List<String> tests = capture.tests();
            for (int reset = 0; reset < tests.size(); reset++) {
                OUT.println(Capture.label(tests, reset));
            }
            return 0;
        }
        for (Capture capture : Capture.everything()) {
            List<String> tests = capture.tests();
            OUT.printf("%-32s %s %6.1f MB  %s%s%n", capture.name(), STARTED.format(capture.started()), capture.bytes() / 1e6,
                    String.join(", ", IntStream.range(0, Math.min(tests.size(), 3)).mapToObj(reset -> Capture.label(tests, reset)).toList()),
                    tests.size() > 3 ? ", … up to " + (tests.size() - 1) : "");
        }
        return 0;
    }

    private static int decode(Options options) throws IOException {
        Capture capture = Capture.find(options.word(0));
        JsonObject end = Decoder.again(capture);
        OUT.println("decoded " + capture.name() + " again: " + summary(end));
        return end.get("errors").getAsInt() == 0 ? 0 : 1;
    }

    static String summary(JsonObject end) {
        JsonObject bytes = end.getAsJsonObject("bytes");
        return end.get("packets") + " packets, " + end.get("errors") + " errors, " + bytes.get(Direction.TO_CLIENT.label) + " bytes to the client, "
                + bytes.get(Direction.TO_SERVER.label) + " to the server";
    }
}
