package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * The door for people in `mpt codegen`: forwards real clients to a server that ticks on request, says what they do, and
 * counts their packets the way docs/protocol.md counts those of a test player. JSON lines on stdin and stdout.
 */
final class Gateway {
    private static final long TIMEOUT_MILLIS = 10_000;

    // Mojang's start-up replaces System.err with a logger as well.
    static final PrintStream LOG = new PrintStream(new FileOutputStream(FileDescriptor.err), true, StandardCharsets.UTF_8);

    private final Set<Link> links = new LinkedHashSet<>();
    private JsonArray events = new JsonArray();
    private int server;

    static int run() throws IOException {
        Registries.loadMinecraft();
        new Gateway().answerUntilClosed();
        return 0;
    }

    private void answerUntilClosed() throws IOException {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = in.readLine()) != null; ) {
            JsonObject request = JsonParser.parseString(line).getAsJsonObject();
            JsonObject answer = new JsonObject();
            answer.add("id", request.get("id"));
            try {
                answer.add("result", handle(request.get("method").getAsString(), request.getAsJsonObject("params")));
            } catch (IOException | RuntimeException | InterruptedException e) {
                JsonObject error = new JsonObject();
                error.addProperty("code", "internal");
                error.addProperty("message", e.toString());
                answer.add("error", error);
            }
            Main.OUT.println(Main.GSON.toJson(answer));
        }
    }

    private JsonObject handle(String method, JsonObject params) throws IOException, InterruptedException {
        return switch (method) {
            case "open" -> open(params);
            case "take" -> take(params.get("tick").getAsLong());
            case "say" -> {
                link(params).say(params.get("text").getAsString());
                yield new JsonObject();
            }
            case "release" -> {
                release(params.get("player").getAsString());
                yield new JsonObject();
            }
            case "kick" -> {
                link(params).kick(params.get("text").getAsString());
                yield new JsonObject();
            }
            default -> throw new IllegalArgumentException("unknown method " + method);
        };
    }

    private JsonObject open(JsonObject params) throws IOException {
        server = params.get("server").getAsInt();
        InetAddress host = InetAddress.getByName(params.get("host").getAsString());
        ServerSocket listener = new ServerSocket(params.get("port").getAsInt(), 50, host);
        Thread.ofPlatform().daemon().name("gateway").start(() -> accept(listener));
        JsonObject answer = new JsonObject();
        answer.addProperty("port", listener.getLocalPort());
        return answer;
    }

    private void accept(ServerSocket listener) {
        while (true) {
            try {
                Socket client = listener.accept();
                Thread.ofPlatform().daemon().name("client").start(() -> new Link(this, client).serve(server));
            } catch (IOException e) {
                LOG.println("gateway: " + e);
                return;
            }
        }
    }

    /** What happened up to this tick, and how many packets of each player the server must have before the next one. */
    private synchronized JsonObject take(long tick) throws InterruptedException {
        long deadline = System.currentTimeMillis() + TIMEOUT_MILLIS;
        while (links.stream().anyMatch(link -> link.isBehind(tick))) {
            long left = deadline - System.currentTimeMillis();
            if (left <= 0) {
                throw new IllegalStateException("the server sent no end marker for tick " + tick);
            }
            wait(left);
        }
        JsonObject sent = new JsonObject();
        links.stream().filter(Link::isPlaying).forEach(link -> sent.addProperty(link.player(), link.sent()));
        JsonObject answer = new JsonObject();
        answer.add("sent", sent);
        answer.add("events", events);
        events = new JsonArray();
        return answer;
    }

    private synchronized Link link(JsonObject params) {
        String player = params.get("player").getAsString();
        return links.stream().filter(link -> link.isPlaying() && link.player().equals(player)).findFirst()
                .orElseThrow(() -> new IllegalStateException(player + " is not in the game"));
    }

    private synchronized void release(String player) throws IOException {
        for (Link link : links) {
            if (link.hasLeft() && link.player().equals(player)) {
                link.release();
            }
        }
    }

    synchronized void opened(Link link) {
        links.add(link);
    }

    synchronized void closed(Link link) {
        links.remove(link);
        notifyAll();
    }

    synchronized void add(JsonObject event) {
        events.add(event);
    }

    synchronized void ticked() {
        notifyAll();
    }
}
