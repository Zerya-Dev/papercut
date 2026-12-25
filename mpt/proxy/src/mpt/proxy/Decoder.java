package mpt.proxy;

import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.EnumMap;
import java.util.HexFormat;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Supplier;
import net.minecraft.SharedConstants;

/** Turns a raw log into the lines of a capture: a header, one line per packet and an end line. */
final class Decoder {
    static final int FORMAT = 1;
    private static final int HEAD_BYTES = 32;

    private final Consumer<JsonObject> out;
    private final Session session = new Session();
    private final Map<Direction, Side> sides = new EnumMap<>(Direction.class);
    private int packets;
    private int errors;
    private RawLog.Chunk last = new RawLog.Chunk(Direction.TO_SERVER, 0, new byte[0]);

    private static final class Side {
        final Frames frames = new Frames();
        final MessageDigest digest = Hash.sha256();
        long bytes;
        boolean lost;
    }

    private Decoder(Consumer<JsonObject> out) {
        this.out = out;
        for (Direction direction : Direction.values()) {
            sides.put(direction, new Side());
        }
    }

    /** Returns the end line. `source` describes where the bytes came from and becomes a part of the header. */
    static JsonObject run(RawLog.Reader in, JsonObject source, Supplier<String> tapFailure, Consumer<JsonObject> out) throws IOException {
        Registries.loadMinecraft();
        JsonObject header = new JsonObject();
        header.addProperty("format", FORMAT);
        header.addProperty("minecraft", SharedConstants.getCurrentVersion().name());
        source.asMap().forEach(header::add);
        out.accept(header);
        Decoder decoder = new Decoder(out);
        for (RawLog.Chunk chunk; (chunk = in.next()) != null; ) {
            decoder.feed(chunk);
        }
        if (tapFailure.get() != null) {
            decoder.problem(decoder.last, tapFailure.get());
        }
        JsonObject end = decoder.end();
        out.accept(end);
        return end;
    }

    /** Decodes the raw bytes of a capture anew, for example because it was interrupted. */
    static JsonObject again(Capture capture) throws IOException {
        JsonObject source = new JsonObject();
        try (BufferedReader in = Files.newBufferedReader(capture.lines())) {
            String header = in.readLine();
            if (header != null) {
                source = JsonParser.parseString(header).getAsJsonObject();
            }
        } catch (NoSuchFileException | JsonParseException ignored) {
            // Interrupted before the header was whole.
        }
        source.remove("format");
        source.remove("minecraft");
        Path temporary = capture.lines().resolveSibling(capture.lines().getFileName() + ".tmp");
        JsonObject end;
        try (BufferedWriter lines = Files.newBufferedWriter(temporary); RawLog.Reader raw = new RawLog.Reader(capture.raw(), size -> true)) {
            end = run(raw, source, () -> null, line -> write(lines, line));
        }
        Files.move(temporary, capture.lines(), StandardCopyOption.ATOMIC_MOVE);
        return end;
    }

    static void write(BufferedWriter out, JsonObject line) {
        try {
            Main.GSON.toJson(line, out);
            out.write('\n');
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private void feed(RawLog.Chunk chunk) {
        Side side = sides.get(chunk.direction());
        last = chunk;
        side.bytes += chunk.data().length;
        side.digest.update(chunk.data());
        if (side.lost) {
            return;
        }
        side.frames.feed(chunk.data());
        try {
            while (!side.lost) {
                if (session.compressed(chunk.direction())) {
                    side.frames.compress();
                }
                Frames.Frame frame = side.frames.next();
                if (frame == null) {
                    return;
                }
                packet(chunk, frame, side.frames.compressed());
                if (session.encrypted()) {
                    sides.values().forEach(each -> each.lost = true);
                    problem(chunk, "encryption starts here, nothing after this can be read: use a server in offline mode");
                }
            }
        } catch (Frames.FramingLost e) {
            side.lost = true;
            problem(chunk, e.getMessage() + ", nothing after byte " + side.frames.offset() + " in this direction can be read");
        }
    }

    private void packet(RawLog.Chunk chunk, Frames.Frame frame, boolean compressed) {
        JsonObject line = line(chunk);
        if (frame.error() != null) {
            line.addProperty("phase", session.phase(chunk.direction()));
            line.addProperty("name", "unreadable");
            line.addProperty("size", frame.packet().length);
            position(line, frame, compressed);
            fail(line, frame.error(), frame.packet());
            out.accept(line);
            return;
        }
        Session.Decoded decoded = session.decode(chunk.direction(), frame.packet());
        line.addProperty("phase", decoded.phase());
        line.addProperty("id", decoded.id());
        line.addProperty("name", decoded.name());
        line.addProperty("size", frame.packet().length);
        position(line, frame, compressed);
        if (decoded.data() != null) {
            line.add("data", decoded.data());
        }
        if (decoded.error() != null) {
            fail(line, decoded.error(), frame.packet());
        }
        out.accept(line);
    }

    private JsonObject line(RawLog.Chunk chunk) {
        JsonObject line = new JsonObject();
        line.addProperty("n", ++packets);
        line.addProperty("us", chunk.micros());
        line.addProperty("dir", chunk.direction().label);
        return line;
    }

    private static void position(JsonObject line, Frames.Frame frame, boolean compressed) {
        line.addProperty("wire", frame.wire());
        line.addProperty("at", frame.offset());
        line.addProperty("compressed", compressed);
    }

    private void fail(JsonObject line, String error, byte[] packet) {
        errors++;
        line.addProperty("error", error);
        line.addProperty("head", HexFormat.of().formatHex(packet, 0, Math.min(packet.length, HEAD_BYTES)));
    }

    private void problem(RawLog.Chunk chunk, String message) {
        errors++;
        JsonObject line = new JsonObject();
        line.addProperty("us", chunk.micros());
        line.addProperty("dir", chunk.direction().label);
        line.addProperty("problem", message);
        out.accept(line);
    }

    private JsonObject end() {
        JsonObject bytes = new JsonObject();
        JsonObject hashes = new JsonObject();
        JsonObject unfinished = new JsonObject();
        sides.forEach((direction, side) -> {
            bytes.addProperty(direction.label, side.bytes);
            hashes.addProperty(direction.label, HexFormat.of().formatHex(side.digest.digest()));
            if (side.frames.waiting() > 0) {
                unfinished.addProperty(direction.label, side.frames.waiting());
            }
        });
        JsonObject end = new JsonObject();
        end.addProperty("end", last.micros());
        end.addProperty("packets", packets);
        end.addProperty("errors", errors);
        end.add("bytes", bytes);
        end.add("sha256", hashes);
        if (!unfinished.isEmpty()) {
            end.add("unfinishedBytes", unfinished);
        }
        return end;
    }
}
