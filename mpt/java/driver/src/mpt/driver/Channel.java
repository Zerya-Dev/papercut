package mpt.driver;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/** One runner, one JSON object per line. The process ends with the connection. */
final class Channel {
    record Request(JsonElement id, String method, JsonObject params) {}

    private static final int CONNECT_TIMEOUT_MILLIS = 120_000;

    private final Gson gson = new GsonBuilder().serializeNulls().create();
    private final BlockingQueue<Request> requests = new LinkedBlockingQueue<>();
    private final ServerSocket listener;
    private OutputStream out;

    Channel() throws IOException {
        listener = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
        listener.setSoTimeout(CONNECT_TIMEOUT_MILLIS);
        Thread.ofPlatform().daemon().name("MPT driver").start(this::readUntilClosed);
    }

    int port() {
        return listener.getLocalPort();
    }

    Request poll(long millis) throws InterruptedException {
        return requests.poll(millis, TimeUnit.MILLISECONDS);
    }

    void result(JsonElement id, Object result) {
        answer(id, "result", result);
    }

    void error(JsonElement id, String code, String message) {
        JsonObject error = new JsonObject();
        error.addProperty("code", code);
        error.addProperty("message", message);
        answer(id, "error", error);
    }

    private void answer(JsonElement id, String kind, Object value) {
        JsonObject answer = new JsonObject();
        answer.add("id", id);
        answer.add(kind, gson.toJsonTree(value));
        try {
            out.write((gson.toJson(answer) + "\n").getBytes(StandardCharsets.UTF_8));
            out.flush();
        } catch (IOException e) {
            exit("the runner is gone: " + e.getMessage());
        }
    }

    private void readUntilClosed() {
        try (Socket socket = listener.accept()) {
            listener.close();
            socket.setTcpNoDelay(true);
            out = socket.getOutputStream();
            var in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
            for (String line; (line = in.readLine()) != null; ) {
                requests.add(parse(line));
            }
            exit("the runner closed the connection");
        } catch (IOException | RuntimeException e) {
            exit("the runner's connection failed: " + e);
        }
    }

    private static Request parse(String line) {
        JsonObject object = JsonParser.parseString(line).getAsJsonObject();
        JsonElement params = object.get("params");
        return new Request(
            object.get("id"),
            object.get("method").getAsString(),
            params != null && params.isJsonObject() ? params.getAsJsonObject() : new JsonObject());
    }

    /** The world is thrown away, so there is nothing to save. */
    private static void exit(String reason) {
        System.err.println("MPT driver: " + reason + ", stopping");
        Runtime.getRuntime().halt(0);
    }
}
