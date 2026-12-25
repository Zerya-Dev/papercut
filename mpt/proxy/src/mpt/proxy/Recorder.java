package mpt.proxy;

import static mpt.proxy.Main.OUT;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.channels.FileLock;
import java.nio.file.Files;
import java.time.ZoneId;
import java.nio.file.FileAlreadyExistsException;
import java.nio.channels.FileChannel;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;

/** Forwards the clients of one server and writes a capture. */
final class Recorder implements Proxy.Connections {
    private static final String READY = "MPT_READY";
    /** Set by `explore --name`. */
    private static final String LABEL = "MPT_CAPTURE";
    private static final DateTimeFormatter NAMED = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");
    private static final long POLL_MILLIS = 5;

    private final Path folder;
    // Held until the process ends, so that nobody takes the capture for an abandoned one.
    private final FileLock lock;
    private final InetSocketAddress server;
    private final Options options;
    private final Options.Filter filter;
    private final Map<Integer, Thread> decoders = new ConcurrentHashMap<>();
    private final Map<Integer, Tap> taps = new ConcurrentHashMap<>();

    private Recorder(Path folder, FileLock lock, InetSocketAddress server, Options options) {
        this.folder = folder;
        this.lock = lock;
        this.server = server;
        this.options = options;
        this.filter = options.filter();
    }

    static int record(Options options) throws IOException {
        InetSocketAddress server = address(options.word(0));
        String name = options.words() > 1 ? options.word(1) : LocalDateTime.now().format(NAMED);
        Path folder = folder(name);
        if (Files.exists(folder)) {
            throw new UsageError("capture " + name + " exists already");
        }
        Files.createDirectory(folder);
        Registries.loadMinecraft();
        Proxy proxy = open(folder, Capture.lock(folder), server, options);
        OUT.println("listening on 127.0.0.1:" + proxy.port() + ", forwarding to " + server.getHostString() + ":" + server.getPort()
                + ", saving to " + folder);
        if (options.has("ready")) {
            writeWhole(Path.of(options.get("ready", null)), proxy.port() + "\n");
        }
        proxy.run();
        return 0;
    }

    /** Stands between the runner of MPT and a server: the runner gets the port of the proxy instead of the game's. */
    static int wrap(Options options) throws IOException {
        String ready = System.getenv(READY);
        if (options.words() != 1 || options.rest().isEmpty() || ready == null) {
            throw new UsageError("wrap needs a name, then -- and the command of a server, and " + READY + " from the runner of MPT");
        }
        Path inner = Path.of(ready + ".server");
        ProcessBuilder command = new ProcessBuilder(options.rest()).inheritIO();
        command.environment().put(READY, inner.toString());
        Process process = command.start();
        Runtime.getRuntime().addShutdownHook(new Thread(process::destroy));
        Thread.ofPlatform().daemon().start(Registries::loadMinecraft);
        try {
            while (!Files.exists(inner)) {
                if (!process.isAlive()) {
                    return process.waitFor();
                }
                Thread.sleep(POLL_MILLIS);
            }
            JsonObject ports = JsonParser.parseString(Files.readString(inner)).getAsJsonObject();
            InetSocketAddress server = new InetSocketAddress(InetAddress.getLoopbackAddress(), ports.get("game").getAsInt());
            Path folder = claim(options.word(0), System.getenv(LABEL));
            Proxy proxy = open(folder, Capture.lock(folder), server, options);
            Thread.ofPlatform().daemon().start(() -> {
                try {
                    proxy.run();
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            });
            ports.addProperty("game", proxy.port());
            ports.addProperty("tests", folder.resolve(Capture.TESTS).toAbsolutePath().toString());
            writeWhole(Path.of(ready), ports + "\n");
            return process.waitFor();
        } catch (InterruptedException e) {
            return 1;
        }
    }

    private static Path folder(String name) throws IOException {
        if (!name.matches("[\\w.-]+")) {
            throw new UsageError("a capture name has only letters, digits and . _ -");
        }
        return Files.createDirectories(Capture.HOME).resolve(name);
    }

    /**
     * A new folder. Without a label it gets the plain name, and an older capture moves aside to `name-<time>`. With one, or
     * while another server records under that name, it gets the next free number.
     */
    private static Path claim(String name, String label) throws IOException {
        String base = label == null || label.isEmpty() ? name : name + "-" + label;
        Path plain = folder(base);
        if (base.equals(name) && Files.exists(plain)) {
            FileLock old = Capture.lock(plain);
            if (old != null) {
                try (FileChannel ignored = old.channel()) {
                    LocalDateTime recorded = LocalDateTime.ofInstant(Files.getLastModifiedTime(plain).toInstant(), ZoneId.systemDefault());
                    Path aside = free(base + "-" + recorded.format(NAMED));
                    Files.move(plain, aside, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                    OUT.println("the older capture " + base + " is now " + aside.getFileName());
                }
            }
        }
        return free(base);
    }

    /** Creates the folder `base`, or `base-2` and so on. */
    private static Path free(String base) throws IOException {
        for (int copy = 1; ; copy++) {
            Path folder = folder(base + (copy == 1 ? "" : "-" + copy));
            try {
                return Files.createDirectory(folder);
            } catch (FileAlreadyExistsException taken) {
                // Another server may have taken it a moment ago.
            }
        }
    }

    private static void writeWhole(Path path, String text) throws IOException {
        Path temporary = path.resolveSibling(path.getFileName() + ".tmp");
        Files.writeString(temporary, text);
        Files.move(temporary, path, StandardCopyOption.ATOMIC_MOVE);
    }

    private static Proxy open(Path folder, FileLock lock, InetSocketAddress server, Options options) throws IOException {
        Recorder recorder = new Recorder(folder, lock, server, options);
        Proxy proxy = new Proxy(InetAddress.getLoopbackAddress(), options.number("listen", 0), server, recorder);
        Runtime.getRuntime().addShutdownHook(new Thread(recorder::finishAll));
        return proxy;
    }

    private static InetSocketAddress address(String text) {
        int colon = text == null ? -1 : text.lastIndexOf(':');
        try {
            return new InetSocketAddress(text.substring(0, colon), Integer.parseInt(text.substring(colon + 1)));
        } catch (RuntimeException e) {
            throw new UsageError("record needs the server as host:port");
        }
    }

    @Override
    public Tap opened(int number) {
        Capture capture = Capture.of(folder, number);
        Tap tap = new Tap(capture.raw());
        taps.put(number, tap);
        decoders.put(number, Thread.ofPlatform().name("decoder-" + number).start(() -> decode(capture, tap)));
        return tap;
    }

    private void decode(Capture capture, Tap tap) {
        JsonObject source = new JsonObject();
        source.addProperty("server", server.getHostString() + ":" + server.getPort());
        source.addProperty("started", tap.opened.toString());
        boolean live = options.has("live");
        boolean[] played = {false};
        try {
            // The runner may kill this process before the decoder has loaded, and only the header tells which test is which.
            Files.writeString(capture.lines(), source + "\n");
        } catch (IOException e) {
            OUT.println("cannot write " + capture.lines() + ": " + e);
        }
        Registries.loadMinecraft();
        try (BufferedWriter lines = Files.newBufferedWriter(capture.lines());
                RawLog.Reader raw = new RawLog.Reader(capture.raw(), size -> tap.await(size, () -> flush(lines)))) {
            JsonObject end = Decoder.run(raw, source, tap::failure, line -> {
                Decoder.write(lines, line);
                if (line.has("format")) {
                    flush(lines);
                }
                played[0] |= line.has("phase") && line.get("phase").getAsString().equals("play");
                if (live && line.has("dir") && filter.matches(new Capture.Line(line, null, 0))) {
                    OUT.println(Text.line(line, "", options.number("width", Main.WIDTH)));
                } else if (!live && (line.has("error") || line.has("problem"))) {
                    OUT.println(Text.line(line, "", Main.WIDTH));
                }
            });
            OUT.println("connection " + capture.name() + " ended: " + Main.summary(end));
        } catch (IOException | RuntimeException e) {
            OUT.println("connection " + capture.name() + " is no longer decoded, its bytes are still forwarded and saved: " + e);
        }
        if (played[0] && options.has("once")) {
            Thread.ofPlatform().start(() -> System.exit(0));
        }
    }

    @Override
    public void closed(int number, Tap tap) {}

    @Override
    public void failed(int number, String reason) {
        OUT.println("connection " + number + " failed: " + reason);
    }

    /** Without this a capture that is interrupted would lose its last lines. */
    private void finishAll() {
        taps.values().forEach(Tap::finish);
        decoders.values().forEach(thread -> {
            try {
                thread.join(10_000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
    }

    private static void flush(BufferedWriter out) {
        try {
            out.flush();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
