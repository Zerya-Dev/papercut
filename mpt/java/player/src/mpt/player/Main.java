package mpt.player;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.server.Bootstrap;

/** Reads requests from stdin and answers on stdout, one JSON object per line. See mpt/docs/protocol.md. */
public final class Main {
    private static final long TIMEOUT_SECONDS = 10;
    private static final long JOIN_TIMEOUT_SECONDS = 30;

    private static final Gson GSON = new Gson();
    private static final OutputStream ANSWERS = new FileOutputStream(FileDescriptor.out);

    private final Map<String, TestPlayer> players = new ConcurrentHashMap<>();

    public static void main(String[] args) throws IOException {
        System.setOut(System.err);
        // Building the data fixers takes long, and only old worlds need them.
        SharedConstants.CHECK_DATA_FIXER_SCHEMA = false;
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        if (args.length == 1 && args[0].equals("--train")) {
            Training.run(Registries.vanilla());
            Runtime.getRuntime().exit(0);
        }
        Thread.ofPlatform().daemon().start(Registries::warmUp);
        new Main().answerUntilClosed();
        Runtime.getRuntime().halt(0);
    }

    private void answerUntilClosed() throws IOException {
        var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = in.readLine()) != null; ) {
            if (!line.isBlank()) {
                answer(line);
            }
        }
    }

    private void answer(String line) throws IOException {
        JsonElement id = null;
        try {
            JsonObject request = JsonParser.parseString(line).getAsJsonObject();
            id = request.get("id");
            JsonElement known = id;
            handle(request.get("method").getAsString(), request.getAsJsonObject("params"))
                .whenComplete((result, error) -> write(known, result, error));
        } catch (RequestError e) {
            write(id, null, e);
        } catch (RuntimeException e) {
            write(id, null, RequestError.invalid("cannot read the request: " + e));
        }
    }

    private CompletableFuture<?> handle(String method, JsonObject params) throws RequestError {
        if (method.equals("status")) {
            return ServerList.ask(params.get("port").getAsInt()).orTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS);
        }
        String name = params.get("player").getAsString();
        if (method.equals("join")) {
            return join(name, params);
        }
        TestPlayer player = players.get(name);
        if (player == null) {
            throw RequestError.invalid(name + " has not joined");
        }
        return switch (method) {
            case "leave" -> {
                players.remove(name);
                yield player.leave();
            }
            case "act" -> player.act(params.getAsJsonObject("action"));
            case "observe" -> player.observe(params.get("tick").getAsLong())
                .orTimeout(TIMEOUT_SECONDS, TimeUnit.SECONDS);
            case "watch" -> player.watch(positions(params.getAsJsonArray("blocks")));
            case "watched" -> player.watched();
            case "debug:chat" -> player.chat(params.get("text").getAsString());
            case "debug:blocks" -> player.blocks();
            case "player:inventory" -> player.inventory();
            case "player:welcome" -> player.welcome();
            case "player:received" -> player.received();
            case "player:column" -> {
                JsonArray chunk = params.getAsJsonArray("chunk");
                yield player.column(chunk.get(0).getAsInt(), chunk.get(1).getAsInt());
            }
            case "player:send" -> player.send(params.getAsJsonArray("packets").asList().stream()
                .map(packet -> Base64.getDecoder().decode(packet.getAsString())).toList());
            default -> throw new RequestError("unsupported", "unknown method " + method);
        };
    }

    private static Set<BlockPos> positions(JsonArray blocks) {
        var positions = new HashSet<BlockPos>();
        for (JsonElement block : blocks) {
            JsonArray pos = block.getAsJsonArray();
            positions.add(new BlockPos(pos.get(0).getAsInt(), pos.get(1).getAsInt(), pos.get(2).getAsInt()));
        }
        return positions;
    }

    /** `player` is what the runner calls the player, and `name` who it says it is, for two with the same name. */
    private CompletableFuture<?> join(String name, JsonObject params) throws RequestError {
        TestPlayer old = players.get(name);
        if (old != null && !old.isLost()) {
            throw RequestError.invalid(name + " has already joined");
        }
        var player = new TestPlayer(
            params.has("name") ? params.get("name").getAsString() : name,
            params.has("view") ? params.get("view").getAsInt() : TestPlayer.DEFAULT_VIEW);
        players.put(name, player);
        return player.join(params.get("port").getAsInt()).orTimeout(JOIN_TIMEOUT_SECONDS, TimeUnit.SECONDS).whenComplete((sent, error) -> {
            if (error != null) {
                players.remove(name, player);
                player.leave();
            }
        });
    }

    private static void write(JsonElement id, Object result, Throwable error) {
        JsonObject answer = new JsonObject();
        answer.add("id", id);
        if (error == null) {
            answer.add("result", GSON.toJsonTree(result == null ? Map.of() : result));
        } else {
            answer.add("error", describe(error instanceof CompletionException && error.getCause() != null ? error.getCause() : error));
        }
        synchronized (ANSWERS) {
            try {
                ANSWERS.write((GSON.toJson(answer) + "\n").getBytes(StandardCharsets.UTF_8));
            } catch (IOException e) {
                Runtime.getRuntime().halt(1);
            }
        }
    }

    private static JsonObject describe(Throwable error) {
        JsonObject described = new JsonObject();
        switch (error) {
            case RequestError e -> {
                described.addProperty("code", e.code);
                described.addProperty("message", e.getMessage());
            }
            case TimeoutException e -> {
                described.addProperty("code", "timeout");
                described.addProperty("message", "the server did not send what the request waits for");
            }
            default -> {
                error.printStackTrace();
                described.addProperty("code", "internal");
                described.addProperty("message", error.toString());
            }
        }
        return described;
    }
}
