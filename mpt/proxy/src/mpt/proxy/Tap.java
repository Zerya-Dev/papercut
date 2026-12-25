package mpt.proxy;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Queue;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.LockSupport;

/** Takes copies of forwarded bytes. The forwarding threads only append to a queue: they never wait, lock or fail here. */
final class Tap {
    private static final long QUEUE_LIMIT = 512L << 20;
    private static final long POLL_NANOS = 500_000;

    /** The same moment on two clocks: the names of tests come with the time of the first one. */
    final Instant opened = Instant.now();
    private final long start = System.nanoTime();
    private final Queue<RawLog.Chunk> queue = new ConcurrentLinkedQueue<>();
    private final AtomicLong queued = new AtomicLong();
    private final Path path;
    private final Thread thread;
    private volatile boolean finished;
    private volatile boolean closed;
    private volatile long written;
    private volatile String failure;

    Tap(Path path) {
        this.path = path;
        this.thread = Thread.ofPlatform().name("tap").start(this::record);
    }

    void offer(Direction direction, byte[] data) {
        if (failure != null) {
            return;
        }
        if (queued.addAndGet(data.length) > QUEUE_LIMIT) {
            failure = "the disk is too slow: more than " + (QUEUE_LIMIT >> 20) + " MiB were waiting, the capture stops here";
            return;
        }
        queue.add(new RawLog.Chunk(direction, (System.nanoTime() - start) / 1000, data));
    }

    void finish() {
        finished = true;
    }

    String failure() {
        return failure;
    }

    /** Blocks until the raw log holds `size` bytes; false when it ended before that. */
    boolean await(long size, Runnable whenIdle) {
        boolean idle = false;
        while (written < size) {
            if (closed) {
                return written >= size;
            }
            if (!idle) {
                whenIdle.run();
                idle = true;
            }
            LockSupport.parkNanos(POLL_NANOS);
        }
        return true;
    }

    private void record() {
        try (RawLog.Writer writer = new RawLog.Writer(path)) {
            written = RawLog.MAGIC.length;
            while (true) {
                boolean last = finished;
                RawLog.Chunk chunk = queue.poll();
                if (chunk != null) {
                    queued.addAndGet(-chunk.data().length);
                    written = writer.write(chunk);
                } else if (last || failure != null) {
                    break;
                } else {
                    LockSupport.parkNanos(POLL_NANOS);
                }
            }
        } catch (IOException e) {
            failure = "cannot write " + path + ": " + e.getMessage();
        } finally {
            queue.clear();
            closed = true;
        }
    }
}
