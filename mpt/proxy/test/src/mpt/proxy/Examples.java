package mpt.proxy;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.IOException;
import java.io.PrintStream;
import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Proves the command line on small captures that are written here, so it needs no server and takes seconds. Uses nothing
 * of the proxy but its command line and its files. Prints one line per claim, exits with 1 when one does not hold.
 */
public final class Examples {
    private static final PrintStream OUT = System.out;
    private static final Path HOME = Path.of(System.getProperty("mpt.captures"));
    private static final String SAM = "00000000-0000-0000-0000-000000000005";
    private static final Pattern COMMAND = Pattern.compile("just proxy (show \\S+ \\d+)");
    private static int failures;

    public static void main(String[] args) throws Exception {
        // Every task has captures of its own.
        try (ExecutorService pool = Executors.newFixedThreadPool(4)) {
            for (Task task : List.<Task>of(Examples::baseline, Examples::captures, Examples::players, Examples::moves, Examples::texts,
                    Examples::names, Examples::pitches, Examples::json, Examples::help)) {
                pool.submit(() -> {
                    try {
                        task.run();
                    } catch (Exception | AssertionError e) {
                        check(false, "finished without an exception: " + e);
                    }
                });
            }
        }
        OUT.println(failures == 0 ? "all examples hold" : failures + " claims do NOT hold");
        System.exit(failures == 0 ? 0 : 1);
    }

    private interface Task {
        void run() throws Exception;
    }

    private static synchronized void check(boolean holds, String claim) {
        failures += holds ? 0 : 1;
        OUT.println((holds ? "ok    " : "FAIL  ") + claim);
    }

    /** A capture as the recorder would write it, with one connection. */
    private static final class Sketch {
        private final StringBuilder lines = new StringBuilder();
        private final StringBuilder tests = new StringBuilder();
        private final Instant started = Instant.parse("2026-01-01T00:00:00Z");
        private int number;
        private long millis;

        Sketch() {
            lines.append("{\"format\":1,\"started\":\"").append(started).append("\"}\n");
        }

        Sketch(String player) {
            this();
            line("c>s", "hello", "{\"name\":\"" + player + "\"}");
            lines.replace(0, lines.length(), lines.toString().replace("\"phase\":\"play\"", "\"phase\":\"login\""));
        }

        Sketch line(String dir, String name, String data) {
            lines.append("{\"n\":%d,\"us\":%d,\"dir\":\"%s\",\"phase\":\"play\",\"id\":0,\"name\":\"%s\",\"size\":1,\"wire\":1,\"at\":0,\"compressed\":false,\"data\":%s}\n"
                    .formatted(++number, ++millis * 1000, dir, name, data));
            return this;
        }

        Sketch sent(String name, String data) {
            return line("s>c", name, data);
        }

        Sketch tick(int tick) {
            return sent("custom_payload", "{\"channel\":\"mpt:tick\",\"tick\":" + tick + "}");
        }

        /** The runner writes the name, then the server resets. `null` is a runner that writes none. */
        Sketch test(String name) {
            millis += 10;
            if (name != null) {
                tests.append("{\"at\":").append(started.toEpochMilli() + millis).append(",\"test\":\"").append(name).append("\"}\n");
            }
            millis += 10;
            return tick(0);
        }

        void save(String name) throws IOException {
            save(name, 1);
        }

        void save(String name, int connection) throws IOException {
            Path folder = Files.createDirectories(HOME.resolve(name));
            Files.writeString(folder.resolve(connection + ".jsonl"), lines + "{\"end\":1,\"packets\":" + number
                    + ",\"errors\":0,\"bytes\":{\"c>s\":0,\"s>c\":0},\"sha256\":{}}\n");
            Files.write(folder.resolve(connection + ".raw"), new byte[0]);
            Files.writeString(folder.resolve("tests"), tests);
        }
    }

    private static String pitched(String name, String pitch) {
        return "{\"sound\":\"" + name + "\",\"pitch\":" + pitch + "}";
    }

    private static void pitches() throws Exception {
        new Sketch().test("t").sent("sound", pitched("block.piston.extend", "0.61")).sent("sound", pitched("block.oak_door.open", "0.91"))
                .sent("sound", pitched("block.lever.click", "0.6")).tick(1).save("pitch-a");
        new Sketch().test("t").sent("sound", pitched("block.piston.extend", "0.84")).sent("sound", pitched("block.oak_door.open", "0.99"))
                .sent("sound", pitched("block.lever.click", "0.6")).tick(1).save("pitch-b");
        check(run("compare", "pitch-a", "pitch-b", "--reset", "1").code == 0, "a random pitch may differ inside its range");
        check(run("compare", "pitch-a", "pitch-b", "--reset", "1", "--keep", "random-pitches").code == 1, "--keep random-pitches compares it");
        new Sketch().test("t").sent("sound", pitched("block.piston.extend", "0.9")).sent("sound", pitched("block.oak_door.open", "0.91"))
                .sent("sound", pitched("block.lever.click", "0.5")).tick(1).save("pitch-c");
        Result wrong = run("compare", "pitch-a", "pitch-c", "--reset", "1");
        check(wrong.code == 1 && wrong.has("random -> 0.9") && wrong.has("0.6 -> 0.5"), "a pitch outside of it, and any other pitch, is compared");
    }

    private static String sound(String name) {
        return "{\"sound\":\"" + name + "\"}";
    }

    private static void baseline() throws Exception {
        new Sketch().test("doors").sent("stop_sound", sound("private")).sent("title", "{\"id\":1,\"speed\":1}").tick(1)
                .test("walls").sent("stop_sound", sound("a")).tick(1).save("base-a");
        new Sketch().test("walls").sent("stop_sound", sound("a")).tick(1)
                .test("doors").sent("title", "{\"id\":2,\"speed\":1}").tick(1).save("base-b");
        String file = HOME.resolve("accepted.json").toString();
        String[] compare = {"compare", "base-a", "base-b", "--baseline", file};

        check(run(compare).code == 2, "a baseline that does not exist is an error, not a pass");
        Result written = run(with(compare, "--accept", "no doors yet"));
        String text = Files.exists(Path.of(file)) ? Files.readString(Path.of(file)) : "";
        check(written.code == 0 && text.contains("no doors yet") && text.contains("s>c stop_sound") && !text.contains("private"),
                "--accept writes names and the reason, never the content of a packet");
        Result pass = run(compare);
        check(pass.code == 0 && pass.has("pass  doors: ") && pass.has("pass  walls: ") && pass.has("pass  joining: "),
                "accepted differences pass, and tests are matched by name although their order differs");
        check(run("compare", "base-a@1", "base-b@2").code == 1, "without the baseline the same comparison fails");

        new Sketch().test("walls").sent("stop_sound", sound("a")).tick(1)
                .test("doors").sent("title", "{\"id\":2,\"speed\":2}").sent("clear_titles", "{}").tick(1).save("base-b");
        Result fresh = run(compare);
        check(fresh.code == 1 && fresh.has("only in B: s>c clear_titles") && fresh.has("speed: 1 -> 2"), "a new packet and a new changed field fail");
        check(!fresh.has("only in A: s>c stop_sound") && fresh.has("1 differences accepted"), "and only they are shown");

        new Sketch().test("doors").sent("stop_sound", sound("private")).sent("stop_sound", sound("more")).sent("title", "{\"id\":1,\"speed\":1}").tick(1)
                .test("walls").sent("stop_sound", sound("a")).tick(1).save("base-more");
        new Sketch().test("doors").sent("title", "{\"id\":2,\"speed\":1}").tick(1).test("walls").sent("stop_sound", sound("a")).tick(1).save("base-b");
        check(run("compare", "base-more", "base-b", "--baseline", file).code == 1, "the same difference more often than accepted fails");

        new Sketch().test("doors").sent("stop_sound", sound("private")).sent("title", "{\"id\":2,\"speed\":1}").tick(1)
                .test("walls").sent("stop_sound", sound("a")).tick(1).save("base-b");
        Result gone = run(compare);
        check(gone.code == 0 && gone.has("no longer occurs: missing: s>c stop_sound"), "an accepted difference that is gone is reported");
        run(with(compare, "--prune"));
        check(!Files.readString(Path.of(file)).contains("stop_sound") && Files.readString(Path.of(file)).contains("s>c title"), "--prune removes exactly that one");

        new Sketch().test("doors").sent("title", "{\"id\":2,\"speed\":1}").sent("stop_sound", sound("private")).tick(1).save("base-b");
        Result absent = run(compare);
        check(absent.code == 1 && absent.has("walls: base-b/1 does not have it"), "a test that was not recorded on one side fails");
        Files.writeString(Path.of(file), Files.readString(Path.of(file)).replace("no doors yet", " "));
        Result reason = run(compare);
        check(reason.code == 2 && reason.has("has no reason"), "an entry without a reason is refused");

        Files.writeString(Path.of(file), "{\"accepted\":[{\"difference\":\"missing\",\"packet\":\"s>c stop_sound\",\"reason\":\"silent\"},"
                + "{\"test\":\"walls\",\"difference\":\"extra\",\"packet\":\"s>c title\",\"reason\":\"loud\"}]}");
        new Sketch().test("doors").sent("stop_sound", sound("a")).sent("stop_sound", sound("b")).tick(1).test("walls").sent("stop_sound", sound("a")).tick(1).save("wide-a");
        new Sketch().test("doors").tick(1).test("walls").sent("title", "{\"id\":1}").tick(1).save("wide-b");
        check(run("compare", "wide-a", "wide-b", "--baseline", file).code == 0, "an entry without test and count holds for every test and any number");
        new Sketch().test("doors").sent("stop_sound", sound("a")).sent("stop_sound", sound("b")).tick(1).save("wide-c");
        check(!run("compare", "wide-c", "wide-c", "--baseline", file).has("no longer occurs"), "and is not reported as gone while other tests of the baseline are missing");
        new Sketch().test("doors").sent("title", "{\"id\":1}").tick(1).test("walls").sent("title", "{\"id\":1}").tick(1).save("wide-b");
        check(run("compare", "wide-a", "wide-b", "--baseline", file).code == 1, "an entry with a test does not hold for another one");

        new Sketch("Alex").test("doors").sent("stop_sound", sound("a")).tick(1).save("two-a", 1);
        new Sketch("Sam").test("doors").tick(1).save("two-a", 2);
        new Sketch("Sam").test("doors").tick(1).save("two-b", 1);
        new Sketch("Alex").test("doors").tick(1).save("two-b", 2);
        String[] two = {"compare", "two-a", "two-b", "--baseline", HOME.resolve("two.json").toString()};
        check(run(with(two, "--accept", "Alex hears nothing yet")).code == 0 && run(two).has("pass  doors, Sam: "), "every player is compared, matched by name");
        new Sketch("Sam").test("doors").sent("stop_sound", sound("a")).tick(1).save("two-a", 2);
        Result other = run(two);
        check(other.code == 1 && other.has("FAIL  doors, Sam: ") && other.has("pass  doors, Alex: "), "what is accepted for one player is not accepted for another");
    }

    private static String[] with(String[] args, String... more) {
        return Stream.concat(Stream.of(args), Stream.of(more)).toArray(String[]::new);
    }

    private static void captures() throws Exception {
        Path folder = Files.createDirectories(HOME.resolve("keep"));
        Files.writeString(folder.resolve("1.raw"), "old");
        wrap("");
        List<Path> kept = named("keep-");
        check(kept.size() == 1 && Files.exists(kept.getFirst().resolve("1.raw")) && !Files.exists(folder.resolve("1.raw")),
                "a new capture moves the old one of its name aside: " + kept.stream().map(Path::getFileName).toList());
        String ready = wrap("before");
        wrap("before");
        check(Files.isDirectory(HOME.resolve("keep-before")) && Files.isDirectory(HOME.resolve("keep-before-2")), "a named one never takes the place of another");
        check(ready.contains("keep-before/tests"), "the runner learns where to write the names of tests");
        Path engines = Files.writeString(HOME.resolve("engines.json"), "{\"kept\":{\"server\":[\"proxy\",\"wrap\",\"keep\"]}}");
        ProcessBuilder command = new ProcessBuilder(System.getProperty("mpt.run"), "proxy", "explore", "nothing.test.ts", "--name", "before");
        command.environment().put("MPT_ENGINES", engines.toString());
        Process explore = command.redirectErrorStream(true).start();
        String said = new String(explore.getInputStream().readAllBytes());
        check(explore.waitFor() == 1 && said.contains("there is already a capture keep-before"), "explore --name refuses a name that is taken: " + said.strip());
    }

    private static List<Path> named(String prefix) throws IOException {
        try (Stream<Path> all = Files.list(HOME)) {
            return all.filter(path -> path.getFileName().toString().startsWith(prefix)).toList();
        }
    }

    /** Wraps a server that becomes ready and exits. Returns what the runner reads. */
    private static String wrap(String label) throws Exception {
        Path ready = Files.createTempDirectory(HOME, ".ready").resolve("ready.json");
        String server = "echo '{\"game\":1,\"driver\":2}' > \"$MPT_READY.x\" && mv \"$MPT_READY.x\" \"$MPT_READY\"; while [ ! -e '" + ready + "' ]; do sleep 0.01; done";
        run(Map.of("MPT_READY", ready.toString(), "MPT_CAPTURE", label), "wrap", "keep", "--", "sh", "-c", server);
        return Files.readString(ready);
    }

    private static String appears(int id) {
        return "{\"id\":%d,\"uuid\":\"%s\",\"type\":\"player\"}".formatted(id, SAM);
    }

    private static void players() throws Exception {
        String list = "{\"actions\":[\"add_player\"],\"entries\":[{\"profileId\":\"%s\",\"profile\":{\"id\":\"%s\",\"name\":\"Sam\"},\"latency\":0}]}".formatted(SAM, SAM);
        new Sketch().sent("player_info_update", list).tick(9).test("see").tick(1).sent("add_entity", appears(7)).tick(2)
                .sent("rotate_head", "{\"entityId\":7,\"yHeadRot\":3}").tick(3).save("sam-late");
        new Sketch().sent("player_info_update", list).sent("add_entity", appears(4)).tick(9).test("see").tick(1).tick(2)
                .sent("rotate_head", "{\"entityId\":4,\"yHeadRot\":3}").tick(3).save("sam-early");
        Result compared = run("compare", "sam-late", "sam-early", "--reset", "1", "--tick", "3");
        check(compared.code == 0 && compared.has("no difference, 1 packets equal"), "a player who appeared before the reset keeps the name");
        check(run("compare", "sam-late", "sam-early", "--reset", "1", "--tick", "1..").has("add_entity player:Sam"), "which is the name in the player list");
    }

    private static void moves() throws Exception {
        String chime = sound("chime");
        new Sketch().test("t").tick(1).sent("stop_sound", chime).tick(2).tick(3).sent("title", "{\"id\":1}").sent("clear_titles", "{}").tick(4).save("move-a");
        new Sketch().test("t").tick(1).tick(2).tick(3).sent("title", "{\"id\":1}").sent("stop_sound", chime).tick(4).sent("clear_titles", "{}").tick(5).save("move-b");
        Result moved = run("compare", "move-a", "move-b", "--reset", "1");
        check(moved.code == 1 && moved.has("moved 2 ticks later in B: s>c stop_sound") && moved.has("moved 1 tick later in B: s>c clear_titles")
                && moved.has("2 differences, 2 moved"), "a packet at another tick is one difference of its own kind, and still a difference");
        Result edge = run("compare", "move-a", "move-b", "--reset", "1", "--tick", "3..4");
        check(edge.has("moved 2 ticks later in B: s>c stop_sound"), "also when one of the two lies outside the chosen ticks");
        String file = HOME.resolve("moved.json").toString();
        run("compare", "move-a", "move-b", "--reset", "1", "--baseline", file, "--accept", "one tick is fine");
        check(run("compare", "move-a", "move-b", "--reset", "1", "--baseline", file).code == 0, "a baseline can accept it");
        new Sketch().test("t").tick(1).tick(2).sent("stop_sound", chime).tick(3).sent("title", "{\"id\":1}").tick(4).sent("clear_titles", "{}").tick(5).save("move-b");
        check(run("compare", "move-a", "move-b", "--reset", "1", "--baseline", file).code == 1, "but only this number of ticks");
        new Sketch().test("t").sent("stop_sound", chime).tick(1).sent("stop_sound", chime).tick(2).tick(3).save("twice-a");
        new Sketch().test("t").sent("stop_sound", chime).tick(1).tick(2).tick(3).save("twice-b");
        check(run("compare", "twice-a", "twice-b", "--reset", "1", "--tick", "2..").has("only in A: s>c stop_sound"),
                "a packet that both have outside the chosen ticks does not hide one that is missing inside");
    }

    private static String chat(String content) {
        return "{\"content\":" + content + ",\"overlay\":false}";
    }

    private static void texts() throws Exception {
        List<String> nested = List.of("{\"text\":\"\",\"color\":\"red\",\"extra\":[{\"translate\":\"a.b\",\"with\":[1,{\"text\":\"Sam\",\"insertion\":\"Sam\"}]}]}",
                "{\"extra\":[\"x\",{\"text\":\"y\",\"bold\":false}],\"text\":\"\"}");
        List<String> flat = List.of("{\"translate\":\"a.b\",\"color\":\"red\",\"with\":[\"1\",\"Sam\"]}", "\"xy\"");
        for (List<String> each : List.of(nested, flat)) {
            Sketch sketch = new Sketch().test("t");
            each.forEach(text -> sketch.sent("system_chat", chat(text)));
            sketch.tick(1).save(each == nested ? "text-a" : "text-b");
        }
        Result read = run("compare", "text-a", "text-b", "--reset", "1");
        check(read.code == 0 && read.has("texts=1"), "texts that read the same are equal, and a lost insertion is counted");
        Result raw = run("compare", "text-a", "text-b", "--reset", "1", "--keep", "texts");
        check(raw.code == 1 && raw.has("content.with"), "--keep texts compares their structure");
        new Sketch().test("t").sent("system_chat", chat("{\"translate\":\"a.b\",\"with\":[1,\"Sam\"]}")).sent("system_chat", chat("\"xy\"")).tick(1).save("text-b");
        check(run("compare", "text-a", "text-b", "--reset", "1").has("content: ⟦red⟧⟪a.b, 1, Sam⟫ -> ⟪a.b, 1, Sam⟫"), "another color is a difference");
        new Sketch().test("t").sent("title", "{\"id\":\"1\"}").tick(1).save("number-a");
        new Sketch().test("t").sent("title", "{\"id\":1}").tick(1).save("number-b");
        check(run("compare", "number-a", "number-b").has("id: \"1\" -> 1"), "a number and its digits as text are shown differently");
    }

    private static void names() throws Exception {
        new Sketch().test("a door opens").sent("stop_sound", sound("door")).tick(1).test("a door closes").sent("stop_sound", sound("wall")).tick(1).save("names-a");
        new Sketch().test("a door closes").sent("stop_sound", sound("wall")).tick(1).save("names-b");
        check(run("compare", "names-a", "names-b", "--test", "closes").code == 0, "--test finds a test by a part of its name, at another number in each capture");
        check(run("compare", "names-a@a door opens", "names-b@closes").code == 1, "so does capture@name");
        Result listed = run("list", "names-a", "--test", "a door closes");
        check(listed.has("sound=wall") && !listed.has("sound=door"), "list takes it too");
        Result many = run("list", "names-a", "--test", "door");
        check(many.code == 2 && many.has("more than one test") && many.has("2 \"a door closes\""), "a part of two names is an error that lists them");
        for (List<String> wrong : List.of(List.of("list", "names-a", "--reset", "3"), List.of("compare", "names-a@3", "names-b@1"),
                List.of("compare", "names-a", "names-b", "--reset", "2"))) {
            Result result = run(wrong.toArray(String[]::new));
            check(result.code == 2 && result.has("no reset") && result.has("these resets: 0 joining, 1 \"a door"), "a reset that does not exist is an error: " + String.join(" ", wrong));
        }
        new Sketch().test(null).tick(1).save("nameless");
        check(run("list", "nameless", "--test", "door").has("recorded without test names"), "a capture without names says so");
        check(run("captures").has("names-a/1") && run("captures", "names-a").has("2 \"a door closes\""), "captures lists captures and their tests");
    }

    private static void json() throws Exception {
        new Sketch("Alex").test("t").sent("title", "{\"id\":1,\"speed\":1}").sent("stop_sound", sound("a")).tick(1).tick(2).save("json-a", 1);
        new Sketch("Sam").test("t").sent("stop_sound", sound("sam")).tick(1).save("json-a", 2);
        new Sketch("Alex").test("t").sent("title", "{\"id\":1,\"speed\":2}").sent("clear_titles", "{}").tick(1).sent("stop_sound", sound("a")).tick(2).save("json-b", 1);
        Result compared = run("compare", "json-a", "json-b", "--test", "t", "--player", "Alex", "--json");
        JsonObject whole = JsonParser.parseString(String.join("", compared.lines)).getAsJsonObject();
        List<String> kinds = new ArrayList<>();
        whole.getAsJsonArray("differences").forEach(each -> kinds.add(each.getAsJsonObject().get("kind").getAsString()));
        check(compared.code == 1 && kinds.equals(List.of("changed", "moved", "extra")), "compare --json is one object with every difference, and still exits with 1: " + kinds);
        JsonObject changed = whole.getAsJsonArray("differences").get(0).getAsJsonObject();
        JsonObject moved = whole.getAsJsonArray("differences").get(1).getAsJsonObject();
        check(changed.getAsJsonArray("details").get(0).getAsString().equals("speed: 1 -> 2") && moved.get("moved").getAsInt() == 1
                && moved.getAsJsonObject("b").get("tick").getAsInt() == 2, "it says which field changed, and how far and to which tick a packet moved");
        Result brief = run("list", "json-a", "--test", "t", "--player", "Sam", "--json", "--brief");
        JsonObject first = JsonParser.parseString(brief.lines.getFirst()).getAsJsonObject();
        check(first.get("text").getAsString().equals("sound=sam") && first.get("tick").getAsInt() == 1 && !first.has("data"), "list --json --brief has the tick and the printed content, for the chosen player");
        check(run("list", "json-a").code == 2 && run("list", "json-a", "--player", "Kim").has("the capture json-a has no player Kim"), "without a player a capture with two is ambiguous, and an unknown one is an error");
    }

    private static void help() throws Exception {
        Result show = run("show");
        check(show.code == 2 && show.has("error: show needs the number of a packet") && !show.has("Exception"), "show without arguments explains itself");
        Result help = run("compare", "--help");
        check(help.code == 0 && help.has("--baseline"), "compare --help is the help");
        new Sketch().test("t").sent("stop_sound", sound("door")).tick(1).save("help-a");
        new Sketch().test("t").sent("stop_sound", sound("wall")).tick(1).save("help-b");
        Matcher command = COMMAND.matcher(String.join("\n", run("compare", "help-a", "help-b").lines));
        List<String> shown = new ArrayList<>();
        while (command.find()) {
            shown.addAll(run(command.group(1).split(" ")).lines);
        }
        check(shown.stream().anyMatch(line -> line.contains("\"door\"")) && shown.stream().anyMatch(line -> line.contains("\"wall\"")),
                "a failed comparison prints commands that show both packets");
        JsonObject json = JsonParser.parseString(String.join("", run("show", "help-a", "2").lines)).getAsJsonObject();
        check(json.has("data"), "show prints one packet as JSON");
    }

    private record Result(int code, List<String> lines) {
        boolean has(String text) {
            return lines.stream().anyMatch(line -> line.contains(text));
        }
    }

    private static Result run(String... args) throws Exception {
        return run(Map.of(), args);
    }

    private static Result run(Map<String, String> environment, String... args) throws Exception {
        List<String> command = new ArrayList<>(List.of(System.getProperty("java.home") + "/bin/java", "-XX:TieredStopAtLevel=1", "-Xshare:auto"));
        command.addAll(ManagementFactory.getRuntimeMXBean().getInputArguments());
        command.addAll(List.of("-cp", System.getProperty("java.class.path"), "mpt.proxy.Main"));
        command.addAll(List.of(args));
        ProcessBuilder builder = new ProcessBuilder(command).redirectErrorStream(true);
        builder.environment().putAll(environment);
        Process process = builder.start();
        List<String> lines = process.inputReader().readAllLines();
        return new Result(process.waitFor(), lines);
    }
}
