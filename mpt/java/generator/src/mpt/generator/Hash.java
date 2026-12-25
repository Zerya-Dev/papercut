package mpt.generator;

import java.nio.charset.StandardCharsets;

/** FNV-1a with 64 bits. Numbers go in with their lowest byte first. */
final class Hash {
    private static final long START = 0xcbf29ce484222325L;
    private static final long PRIME = 0x100000001b3L;

    private long value = START;

    static long of(String text) {
        var hash = new Hash();
        for (var part : text.getBytes(StandardCharsets.UTF_8)) {
            hash.add(part, 1);
        }
        return hash.value;
    }

    Hash add(long number, int bytes) {
        for (var i = 0; i < bytes; i++) {
            value = (value ^ (number >>> 8 * i & 255)) * PRIME;
        }
        return this;
    }

    @Override
    public String toString() {
        return String.format("%016x", value);
    }
}
