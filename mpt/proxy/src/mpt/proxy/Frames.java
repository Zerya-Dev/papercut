package mpt.proxy;

import java.util.Arrays;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

/** Splits one direction of a connection into packets. */
final class Frames {
    static final int MAX_PACKET = 8 << 20;

    /** `error` says why the frame could not be opened; `packet` is then what the frame holds. */
    record Frame(long offset, int wire, byte[] packet, String error) {}

    private byte[] buffer = new byte[1 << 16];
    private int start;
    private int end;
    private long offset;
    private boolean compressed;
    private final Inflater inflater = new Inflater();

    void compress() {
        compressed = true;
    }

    boolean compressed() {
        return compressed;
    }

    long offset() {
        return offset;
    }

    int waiting() {
        return end - start;
    }

    void feed(byte[] data) {
        if (end + data.length > buffer.length) {
            int size = end - start;
            byte[] target = size + data.length > buffer.length ? new byte[(size + data.length) * 2] : buffer;
            System.arraycopy(buffer, start, target, 0, size);
            buffer = target;
            start = 0;
            end = size;
        }
        System.arraycopy(data, 0, buffer, end, data.length);
        end += data.length;
    }

    /** The next whole frame, or null when more bytes are needed. */
    Frame next() throws FramingLost {
        int length = 0;
        int header = 0;
        while (true) {
            if (header == 3) {
                throw new FramingLost("a frame length is longer than 21 bits");
            }
            if (start + header >= end) {
                return null;
            }
            byte b = buffer[start + header];
            length |= (b & 0x7f) << (7 * header++);
            if (b >= 0) {
                break;
            }
        }
        if (end - start - header < length) {
            return null;
        }
        byte[] body = Arrays.copyOfRange(buffer, start + header, start + header + length);
        long at = offset;
        int wire = header + length;
        start += wire;
        offset += wire;
        try {
            return new Frame(at, wire, open(body, compressed, inflater), null);
        } catch (BadFrame e) {
            return new Frame(at, wire, body, e.getMessage());
        }
    }

    /** The packet inside a complete frame, given with its length prefix. */
    static byte[] unwrap(byte[] wire, boolean compressed) throws BadFrame {
        int header = 1;
        while (wire[header - 1] < 0) {
            header++;
        }
        return open(Arrays.copyOfRange(wire, header, wire.length), compressed, new Inflater());
    }

    private static byte[] open(byte[] body, boolean compressed, Inflater inflater) throws BadFrame {
        if (body.length == 0) {
            throw new BadFrame("empty frame");
        }
        if (!compressed) {
            return body;
        }
        int[] cursor = {0};
        int size = readVarInt(body, cursor);
        if (size == 0) {
            return Arrays.copyOfRange(body, cursor[0], body.length);
        }
        if (size < 0 || size > MAX_PACKET) {
            throw new BadFrame("impossible uncompressed size " + size);
        }
        byte[] out = new byte[size];
        inflater.reset();
        inflater.setInput(body, cursor[0], body.length - cursor[0]);
        try {
            int filled = 0;
            for (int count; filled < size && (count = inflater.inflate(out, filled, size - filled)) > 0; ) {
                filled += count;
            }
            if (filled < size || inflater.inflate(new byte[1]) > 0) {
                throw new BadFrame("uncompressed size is not the declared " + size);
            }
        } catch (DataFormatException e) {
            throw new BadFrame("bad compression: " + e.getMessage());
        }
        return out;
    }

    static int readVarInt(byte[] data, int[] cursor) throws BadFrame {
        int value = 0;
        for (int i = 0; i < 5; i++) {
            if (cursor[0] >= data.length) {
                throw new BadFrame("the packet ends inside a number");
            }
            byte b = data[cursor[0]++];
            value |= (b & 0x7f) << (7 * i);
            if (b >= 0) {
                return value;
            }
        }
        throw new BadFrame("a number is longer than 5 bytes");
    }

    static final class BadFrame extends Exception {
        BadFrame(String message) {
            super(message);
        }
    }

    /** The boundaries between packets are unknown from here on. */
    static final class FramingLost extends Exception {
        FramingLost(String message) {
            super(message);
        }
    }
}
