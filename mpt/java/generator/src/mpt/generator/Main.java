package mpt.generator;

import com.google.gson.Gson;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.StreamSupport;
import net.minecraft.SharedConstants;
import net.minecraft.world.level.ChunkPos;

/** Vanilla's world generation without a server. One JSON object per line, see "World generation" in docs/protocol.md. */
public final class Main {
    private static final int PROTOCOL = 1;

    private final Gson gson = new Gson();
    private final PrintStream out;
    private World world;

    private Main(PrintStream out) {
        this.out = out;
    }

    public static void main(String[] args) throws IOException {
        var out = new PrintStream(System.out, false, StandardCharsets.UTF_8);
        System.setOut(System.err);
        new Main(out).serve();
        // Threads of the game would keep the process alive.
        Runtime.getRuntime().halt(0);
    }

    private void serve() throws IOException {
        var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        for (String line; (line = in.readLine()) != null; ) {
            var request = JsonParser.parseString(line).getAsJsonObject();
            var answer = new JsonObject();
            answer.add("id", request.get("id"));
            try {
                answer.add("result", gson.toJsonTree(answer(request.get("method").getAsString(), request.getAsJsonObject("params"))));
            } catch (InvalidRequest error) {
                answer.add("error", error(error.code, error.getMessage()));
            } catch (Exception error) {
                error.printStackTrace();
                answer.add("error", error("internal", error.toString()));
            }
            out.println(gson.toJson(answer));
            out.flush();
        }
    }

    private static JsonObject error(String code, String message) {
        var error = new JsonObject();
        error.addProperty("code", code);
        error.addProperty("message", message);
        return error;
    }

    private Object answer(String method, JsonObject params) throws Exception {
        return switch (method) {
            case "hello" -> hello(params.get("protocol").getAsInt());
            case "world" -> open(params);
            case "hashes" -> forEach(params, chunk -> new ChunkLayers(world(), chunk).hashes(layers(params)));
            case "look" -> look(params);
            case "features" -> new ChunkLayers(world(), chunkOf(params.get("chunk"))).changes();
            case "time" -> time(params);
            case "time-square" -> timeSquare(params);
            case "vanilla:structures" -> structures(params);
            case "vanilla:traits" -> forEach(params, chunk -> new ChunkLayers(world(), chunk).traits());
            case "vanilla:light" -> Lights.run(world(), params.getAsJsonArray("lines"), params.has("whole"));
            case "vanilla:spawning" -> forEach(params, chunk -> Spawning.isTried(world(), chunk));
            case "vanilla:ties" -> forEach(params, chunk -> Ties.around(world(), chunk));
            default -> throw new InvalidRequest("unsupported", "unknown method " + method);
        };
    }

    private Object hello(int protocol) throws InvalidRequest {
        if (protocol != PROTOCOL) {
            throw new InvalidRequest("unsupported", "this generator speaks protocol " + PROTOCOL);
        }
        SharedConstants.tryDetectVersion();
        var version = SharedConstants.getCurrentVersion().id();
        return Map.of("protocol", PROTOCOL, "engine", "vanilla", "engineVersion", version, "minecraft", version,
            "layers", Layer.names(), "structureSets", List.of("*"), "extensions", List.of("vanilla:structures", "vanilla:traits", "vanilla:light", "vanilla:ties", "vanilla:spawning"));
    }

    private Object open(JsonObject params) throws Exception {
        List<Path> packs = strings(params.getAsJsonArray("packs")).stream().map(Path::of).toList();
        // The old one goes first, because both together need a lot of memory.
        world = null;
        world = new World(Game.load(packs), params.get("dimension").getAsString(), params.get("preset").getAsString(),
            Long.parseLong(params.get("seed").getAsString()),
            params.has("structures") ? Set.copyOf(strings(params.getAsJsonArray("structures"))) : Set.of());
        return Map.of("minY", world.minY(), "height", world.height());
    }

    private World world() throws InvalidRequest {
        if (world == null) {
            throw new InvalidRequest("invalid", "there is no world yet");
        }
        return world;
    }

    private Object look(JsonObject params) throws InvalidRequest {
        var layers = new ChunkLayers(world(), chunkOf(params.get("chunk")));
        var layer = Layer.of(params.get("layer").getAsString());
        var box = layer == Layer.FEATURES && params.has("count") ? layers.features(params.get("count").getAsInt()) : layers.get(layer);
        return box.describe();
    }

    private Object structures(JsonObject params) throws InvalidRequest {
        if (world().structures == null) {
            throw InvalidRequest.invalid("this world has no structures");
        }
        world().forget();
        return world().structures.around(chunkOf(params.get("chunk")), params.get("radius").getAsInt());
    }

    private Object time(JsonObject params) throws Exception {
        var started = System.nanoTime();
        forEach(params, chunk -> new ChunkLayers(world(), chunk).build());
        return Map.of("nanoseconds", System.nanoTime() - started);
    }

    private Object timeSquare(JsonObject params) throws Exception {
        world().forget();
        try (var pool = pool(params)) {
            return new Square(world(), chunkOf(params.get("chunk")), params.get("side").getAsInt()).time(pool);
        }
    }

    private interface Work<T> {
        T on(ChunkPos chunk) throws Exception;
    }

    private <T> List<T> forEach(JsonObject params, Work<T> work) throws Exception {
        var chunks = params.getAsJsonArray("chunks").asList().stream().map(Main::chunkOf).toList();
        world().forget();
        var results = new ArrayList<T>();
        try (var pool = pool(params)) {
            var running = chunks.stream().map(chunk -> pool.submit((Callable<T>) () -> work.on(chunk))).toList();
            for (var result : running) {
                results.add(result.get());
            }
        } catch (ExecutionException error) {
            throw error.getCause() instanceof Exception cause ? cause : error;
        }
        return results;
    }

    private static ExecutorService pool(JsonObject params) {
        return Executors.newFixedThreadPool(params.has("threads") ? params.get("threads").getAsInt() : 1);
    }

    private static List<Layer> layers(JsonObject params) throws InvalidRequest {
        var layers = new ArrayList<Layer>();
        for (var name : strings(params.getAsJsonArray("layers"))) {
            layers.add(Layer.of(name));
        }
        return layers;
    }

    private static ChunkPos chunkOf(JsonElement chunk) {
        return new ChunkPos(chunk.getAsJsonArray().get(0).getAsInt(), chunk.getAsJsonArray().get(1).getAsInt());
    }

    private static List<String> strings(JsonArray array) {
        return StreamSupport.stream(array.spliterator(), false).map(JsonElement::getAsString).toList();
    }
}
