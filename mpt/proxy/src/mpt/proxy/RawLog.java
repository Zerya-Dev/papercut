package mpt.proxy;

import java.io.Closeable;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.channels.Channels;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.function.LongPredicate;

/**
 * The bytes of one connection as they passed through the proxy: a magic line, then for each chunk its direction (1 byte),
 * time in microseconds (8), length (4) and data.
 */
final class RawLog {
    static final byte[] MAGIC = "MPTRAW1\n".getBytes(StandardCharsets.US_ASCII);
    private static final int HEADER = 13;

    record Chunk(Direction direction, long micros, byte[] data) {}

    private RawLog() {}

    static final class Writer implements Closeable {
        private final FileChannel file;
        private long position;

        Writer(Path path) throws IOException {
            file = FileChannel.open(path, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE);
            write(ByteBuffer.wrap(MAGIC));
        }

        long write(Chunk chunk) throws IOException {
            ByteBuffer header = ByteBuffer.allocate(HEADER);
            header.put((byte) chunk.direction.ordinal()).putLong(chunk.micros).putInt(chunk.data.length).flip();
            ByteBuffer[] parts = {header, ByteBuffer.wrap(chunk.data)};
            while (parts[1].hasRemaining()) {
                position += file.write(parts);
            }
            return position;
        }

        private void write(ByteBuffer buffer) throws IOException {
            while (buffer.hasRemaining()) {
                position += file.write(buffer);
            }
        }

        @Override
        public void close() throws IOException {
            file.close();
        }
    }

    static final class Reader implements Closeable {
        private final DataInputStream in;
        private final LongPredicate available;
        private long position;

        /** `available` blocks until the file holds that many bytes and says false when it never will. */
        Reader(Path path, LongPredicate available) throws IOException {
            FileChannel file = FileChannel.open(path, StandardOpenOption.READ);
            InputStream stream = Channels.newInputStream(file);
            this.in = new DataInputStream(new java.io.BufferedInputStream(stream, 1 << 16));
            this.available = available;
            if (!available.test(MAGIC.length) || !java.util.Arrays.equals(in.readNBytes(MAGIC.length), MAGIC)) {
                in.close();
                throw new UsageError(path + " is not a raw capture");
            }
            position = MAGIC.length;
        }

        Chunk next() throws IOException {
            if (!available.test(position + HEADER)) {
                return null;
            }
            try {
                Direction direction = Direction.values()[in.readByte()];
                long micros = in.readLong();
                byte[] data = new byte[in.readInt()];
                position += HEADER + data.length;
                if (!available.test(position)) {
                    return null;
                }
                in.readFully(data);
                return new Chunk(direction, micros, data);
            } catch (EOFException truncated) {
                return null;
            }
        }

        @Override
        public void close() throws IOException {
            in.close();
        }
    }

    /** Copies `length` bytes at `offset` of one direction's stream. */
    static byte[] slice(Path path, Direction direction, long offset, int length) throws IOException {
        byte[] out = new byte[length];
        int filled = 0;
        long at = 0;
        try (Reader reader = new Reader(path, ignored -> true)) {
            for (Chunk chunk; filled < length && (chunk = reader.next()) != null; ) {
                if (chunk.direction != direction) {
                    continue;
                }
                long from = Math.max(offset + filled - at, 0);
                if (from < chunk.data.length) {
                    int count = (int) Math.min(chunk.data.length - from, length - filled);
                    System.arraycopy(chunk.data, (int) from, out, filled, count);
                    filled += count;
                }
                at += chunk.data.length;
            }
        }
        if (filled < length) {
            throw new UsageError(path + " ends before this packet");
        }
        return out;
    }
}
