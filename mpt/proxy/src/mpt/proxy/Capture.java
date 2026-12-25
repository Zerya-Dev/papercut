package mpt.proxy;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.FileTime;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.NavigableMap;
import java.util.Objects;
import java.util.TreeMap;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;
import java.util.stream.IntStream;
import java.util.stream.Stream;

/**
 * One connection on disk: `N.raw` holds the bytes and `N.jsonl` what they mean. A capture is a folder of connections,
 * because a client also opens short ones to ask for the server's status.
 */
record Capture(Path lines, Path raw) {
    private static final int TAIL = 1024;
    static final Path HOME = Path.of(System.getProperty("mpt.captures", ".mpt/captures"));

    /**
     * `reset` counts the markers of tick 0, with which MPT starts a test. `tick` is null outside ticks: no marker follows, or
     * before the first reset, where the number of ticks means nothing.
     */
    record Line(JsonObject json, Long tick, int reset) {
        boolean isPacket() {
            return json.has("n");
        }

        int number() {
            return json.get("n").getAsInt();
        }

        String text(String field) {
            JsonElement value = json.get(field);
            return value == null ? "" : value.getAsString();
        }

        long micros() {
            return json.get("us").getAsLong();
        }

        JsonElement data() {
            return json.get("data");
        }
    }

    static Capture of(Path folder, int connection) {
        return new Capture(folder.resolve(connection + ".jsonl"), folder.resolve(connection + ".raw"));
    }

    static final String JOINING = "joining";
    /** Written by the runner of MPT, see `tests` in its docs/protocol.md. */
    static final String TESTS = "tests";
    private static final int LISTED = 20;

    /** Accepts `name`, `name/2`, a path to either, or null for the newest capture. */
    static Capture find(String text) throws IOException {
        Path named = text == null ? newest() : HOME.resolve(text);
        Path folder = Files.exists(named) || Files.exists(connection(named)) ? named : Path.of(text);
        Path file = connection(folder);
        if (Files.isRegularFile(file)) {
            finish(file.toAbsolutePath().getParent());
            return of(folder.toAbsolutePath().getParent(), Integer.parseInt(folder.getFileName().toString()));
        }
        if (!Files.isDirectory(folder)) {
            throw new UsageError("no capture " + (text == null ? "yet" : text) + " in " + HOME);
        }
        List<Capture> choice = connections(folder);
        if (choice.size() != 1) {
            throw new UsageError(choice.isEmpty() ? "no client has connected in " + folder
                    : "choose a connection: " + String.join(", ", choice.stream().map(Capture::name).toList()));
        }
        return choice.getFirst();
    }

    /** The connections of players, or all of them when nobody has played. */
    static List<Capture> connections(Path folder) throws IOException {
        finish(folder);
        List<Path> connections;
        try (Stream<Path> files = Files.list(folder)) {
            connections = files.filter(path -> path.toString().endsWith(".jsonl")).sorted().toList();
        }
        List<Path> joined = new ArrayList<>();
        for (Path path : connections) {
            try (Stream<String> all = Files.lines(path)) {
                if (all.anyMatch(line -> line.contains("\"phase\":\"play\""))) {
                    joined.add(path);
                }
            }
        }
        return (joined.isEmpty() ? connections : joined).stream().map(path -> of(folder, number(path))).toList();
    }

    /** Like `find`, but a name stands for all of its connections. */
    static List<Capture> findAll(String text) throws IOException {
        Path folder = HOME.resolve(text);
        List<Capture> all = Files.isDirectory(folder) ? connections(folder) : List.of(find(text));
        if (all.isEmpty()) {
            throw new UsageError("no client has connected in " + folder);
        }
        return all;
    }

    /** The name with which the client logged in, or null. */
    String player() throws IOException {
        String[] player = {null};
        read(line -> {
            if (line.isPacket() && line.text("phase").equals("login") && line.text("name").equals("hello") && line.data() instanceof JsonObject hello) {
                player[0] = hello.get("name").getAsString();
            }
            return player[0] == null && !line.text("phase").equals("play");
        });
        return player[0];
    }

    private static Path connection(Path path) {
        return path.resolveSibling(path.getFileName() + ".jsonl");
    }

    /** The lock of a capture is held by the process that records it. Null when another one does. */
    static FileLock lock(Path folder) throws IOException {
        FileChannel file = FileChannel.open(folder.resolve("lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
        FileLock lock = file.tryLock();
        if (lock == null) {
            file.close();
        }
        return lock;
    }

    /** The runner kills its servers, and with them a recorder that may still be decoding. The raw bytes are complete. */
    private static void finish(Path folder) throws IOException {
        List<Path> raws;
        try (Stream<Path> files = Files.list(folder)) {
            raws = files.filter(path -> path.toString().endsWith(".raw")).toList();
        }
        List<Capture> open = raws.stream().map(path -> of(folder, Integer.parseInt(path.getFileName().toString().replace(".raw", ""))))
                .filter(capture -> !capture.ended()).toList();
        if (open.isEmpty()) {
            return;
        }
        FileLock lock = lock(folder);
        if (lock == null) {
            return;
        }
        try (FileChannel locked = lock.channel()) {
            for (Capture capture : open) {
                System.err.println("decoding the rest of " + capture.name());
                Decoder.again(capture);
            }
        }
    }

    private boolean ended() {
        try (FileChannel file = FileChannel.open(lines)) {
            ByteBuffer tail = ByteBuffer.allocate(TAIL);
            file.read(tail, Math.max(0, file.size() - TAIL));
            String text = new String(tail.array(), 0, tail.position(), StandardCharsets.UTF_8);
            return text.endsWith("\n") && text.substring(text.lastIndexOf('\n', text.length() - 2) + 1).contains("\"end\":");
        } catch (IOException e) {
            return false;
        }
    }

    private static int number(Path path) {
        return Integer.parseInt(path.getFileName().toString().replace(".jsonl", ""));
    }

    /** All connections of all captures, the oldest first. */
    static List<Capture> everything() throws IOException {
        List<Capture> all = new ArrayList<>();
        if (Files.isDirectory(HOME)) {
            List<Path> folders;
            try (Stream<Path> files = Files.list(HOME)) {
                folders = files.filter(Files::isDirectory).toList();
            }
            for (Path folder : folders) {
                try {
                    all.addAll(connections(folder));
                } catch (UsageError | IOException e) {
                    System.err.println("left out " + folder.getFileName() + ": " + e.getMessage());
                }
            }
        }
        // Another process is still recording these.
        all.removeIf(capture -> !capture.ended());
        List<Map.Entry<Instant, Capture>> dated = new ArrayList<>();
        for (Capture capture : all) {
            dated.add(Map.entry(capture.started(), capture));
        }
        dated.sort(Map.Entry.comparingByKey());
        return dated.stream().map(Map.Entry::getValue).toList();
    }

    long bytes() throws IOException {
        return Files.size(lines) + Files.size(raw);
    }

    private static Path newest() throws IOException {
        if (!Files.isDirectory(HOME)) {
            throw new UsageError("no capture yet in " + HOME);
        }
        try (Stream<Path> folders = Files.list(HOME)) {
            return folders.filter(Files::isDirectory)
                    .max(Comparator.comparingLong(path -> path.toFile().lastModified()))
                    .orElseThrow(() -> new UsageError("no capture yet in " + HOME));
        }
    }

    String name() {
        return raw.getParent().getFileName() + "/" + raw.getFileName().toString().replace(".raw", "");
    }

    /** Calls `each` for every line after the header until it returns false. */
    void read(Predicate<Line> each) throws IOException {
        NavigableMap<Integer, Marker> markers = markers();
        boolean hasResets = !markers.isEmpty() && markers.lastEntry().getValue().reset > 0;
        try (BufferedReader in = Files.newBufferedReader(lines)) {
            int row = 0;
            for (String text; (text = in.readLine()) != null; row++) {
                if (row == 0) {
                    continue;
                }
                JsonObject json = JsonParser.parseString(text).getAsJsonObject();
                var marker = markers.ceilingEntry(row);
                boolean play = json.has("phase") && json.get("phase").getAsString().equals("play");
                int reset = marker != null ? marker.getValue().reset : markers.isEmpty() ? 0 : markers.lastEntry().getValue().reset;
                Long tick = !play || marker == null || hasResets && reset == 0 ? null : (Long) marker.getValue().tick;
                if (!each.test(new Line(json, tick, reset))) {
                    return;
                }
            }
        }
    }

    List<Line> all() throws IOException {
        List<Line> all = new ArrayList<>();
        read(all::add);
        return all;
    }

    /** What follows each reset, by its number: joining comes before the first one. A test whose name is unknown is null. */
    List<String> tests() throws IOException {
        TreeMap<Long, String> starts = new TreeMap<>();
        Path names = lines.resolveSibling(TESTS);
        if (Files.exists(names)) {
            for (String line : Files.readAllLines(names)) {
                JsonObject start = JsonParser.parseString(line).getAsJsonObject();
                starts.put(TimeUnit.MILLISECONDS.toMicros(start.get("at").getAsLong()), start.get("test").getAsString());
            }
        }
        long opened = ChronoUnit.MICROS.between(Instant.EPOCH, started());
        List<String> tests = new ArrayList<>(List.of(JOINING));
        for (Marker marker : markers().values()) {
            if (marker.tick == 0) {
                var start = starts.floorEntry(opened + marker.micros);
                tests.add(start == null ? null : start.getValue());
            }
        }
        return tests;
    }

    Instant started() throws IOException {
        try (BufferedReader in = Files.newBufferedReader(lines)) {
            JsonElement started = JsonParser.parseString(in.readLine()).getAsJsonObject().get("started");
            // An interrupted recording may have lost its header. Its bytes begin a moment after its file.
            return started != null ? Instant.parse(started.getAsString())
                    : ((FileTime) Files.getAttribute(raw, "creationTime")).toInstant();
        }
    }

    static String label(List<String> tests, int reset) {
        return reset == 0 ? "0 " + JOINING : reset + (tests.get(reset) == null ? "" : " \"" + tests.get(reset) + "\"");
    }

    private String choices(List<String> tests) {
        String all = String.join(", ", IntStream.range(0, Math.min(tests.size(), LISTED)).mapToObj(reset -> label(tests, reset)).toList());
        return name() + " has these resets: " + all + (tests.size() > LISTED ? ", … up to " + (tests.size() - 1) : "");
    }

    void requireReset(long reset) throws IOException {
        List<String> tests = tests();
        if (reset < 0 || reset >= tests.size()) {
            throw new UsageError("no reset " + reset + ". " + choices(tests));
        }
    }

    /** The first reset of the test with this name, or else of the only one whose name contains it. */
    int reset(String test) throws IOException {
        List<String> tests = tests();
        if (tests.contains(test)) {
            return tests.indexOf(test);
        }
        List<String> similar = tests.stream().filter(name -> name != null && name.contains(test)).distinct().toList();
        if (similar.size() == 1) {
            return tests.indexOf(similar.getFirst());
        }
        String unnamed = tests.size() > 1 && tests.subList(1, tests.size()).stream().allMatch(Objects::isNull)
                ? "it was recorded without test names, use --reset. " : "";
        throw new UsageError((similar.isEmpty() ? "no test \"" : "more than one test \"") + test + "\": " + unnamed + choices(tests));
    }

    private record Marker(long tick, int reset, long micros) {}

    /** By the row of the marker, which is the last packet of its tick. */
    private NavigableMap<Integer, Marker> markers() throws IOException {
        NavigableMap<Integer, Marker> markers = new TreeMap<>();
        int resets = 0;
        try (BufferedReader in = Files.newBufferedReader(lines)) {
            int row = 0;
            for (String text; (text = in.readLine()) != null; row++) {
                JsonObject json = text.contains("\"" + Text.TICK_CHANNEL + "\"") ? JsonParser.parseString(text).getAsJsonObject() : null;
                Long tick = json == null ? null : Text.marker(json);
                if (tick != null) {
                    resets += tick == 0 ? 1 : 0;
                    markers.put(row, new Marker(tick, resets, json.get("us").getAsLong()));
                }
            }
        }
        return markers;
    }
}
