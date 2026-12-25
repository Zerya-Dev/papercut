package mpt.proxy;

import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Map;
import java.util.Queue;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;

/** Stands on one side of the proxy and hashes what really passed there. It can also add frames, or take marked ones out. */
final class Relay {
    private final ServerSocket listener = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
    private final int target;
    private final Map<Direction, MessageDigest> digests = Map.of(Direction.TO_CLIENT, Hash.sha256(), Direction.TO_SERVER, Hash.sha256());
    private final Map<Direction, Long> bytes = new ConcurrentHashMap<>();
    private final Queue<byte[]> additions = new ConcurrentLinkedQueue<>();
    private final Set<String> removals = ConcurrentHashMap.newKeySet();
    private final Thread thread;

    Relay(int target) throws IOException {
        this.target = target;
        this.thread = Thread.ofPlatform().daemon().start(this::serve);
    }

    int port() {
        return listener.getLocalPort();
    }

    /** Sends a whole frame to the client side before the next frame of the server. */
    void add(byte[] frame) {
        additions.add(frame);
    }

    /** This frame of the client is counted, but does not go on to the server. */
    void remove(byte[] frame) {
        removals.add(HexFormat.of().formatHex(frame));
    }

    boolean idle() {
        return additions.isEmpty() && removals.isEmpty();
    }

    String result(Direction direction) throws InterruptedException {
        thread.join();
        return bytes.getOrDefault(direction, 0L) + " bytes, sha256 " + HexFormat.of().formatHex(digests.get(direction).digest());
    }

    private void serve() {
        try (listener; Socket client = listener.accept(); Socket server = new Socket(InetAddress.getLoopbackAddress(), target)) {
            client.setTcpNoDelay(true);
            server.setTcpNoDelay(true);
            Thread back = Thread.ofPlatform().daemon().start(() -> pump(server, client, Direction.TO_CLIENT));
            pump(client, server, Direction.TO_SERVER);
            back.join();
        } catch (IOException | InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    private void pump(Socket from, Socket to, Direction direction) {
        try {
            DataInputStream in = new DataInputStream(new java.io.BufferedInputStream(from.getInputStream(), 1 << 16));
            OutputStream out = to.getOutputStream();
            for (byte[] frame; (frame = frame(in)) != null; ) {
                if (direction == Direction.TO_CLIENT) {
                    for (byte[] added; (added = additions.poll()) != null; ) {
                        count(direction, added);
                        out.write(added);
                    }
                }
                count(direction, frame);
                if (direction == Direction.TO_CLIENT || !removals.remove(HexFormat.of().formatHex(frame))) {
                    out.write(frame);
                }
            }
            to.shutdownOutput();
        } catch (IOException ignored) {
            // The other side left.
        }
    }

    private void count(Direction direction, byte[] data) {
        digests.get(direction).update(data);
        bytes.merge(direction, (long) data.length, Long::sum);
    }

    private static byte[] frame(DataInputStream in) throws IOException {
        byte[] header = new byte[3];
        int size = 0;
        int length = 0;
        do {
            int b = in.read();
            if (b < 0) {
                return null;
            }
            header[size] = (byte) b;
            length |= (b & 0x7f) << (7 * size++);
        } while (header[size - 1] < 0);
        byte[] frame = Arrays.copyOf(header, size + length);
        in.readFully(frame, size, length);
        return frame;
    }
}
