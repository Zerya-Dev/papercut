package mpt.proxy;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;
import net.minecraft.network.ProtocolInfo;
import net.minecraft.network.protocol.game.GameProtocols;

/**
 * What the proxy costs: replays a capture of real traffic with and without it, so that decoding has its real load, then
 * measures round trips of a small packet and the speed of a burst of the same traffic.
 */
public final class Bench {
    private static final int ROUND_TRIPS = 5000;
    private static final int PACED_TRIPS = 500;
    private static final int BURSTS = 4;
    private static final int ROUNDS = 5;
    private static final PrintStream OUT = System.out;

    private record Connection(Socket client, Socket server) {}

    public static void main(String[] args) throws Exception {
        Registries.loadMinecraft();
        List<RawLog.Chunk> chunks = new ArrayList<>();
        try (RawLog.Reader in = new RawLog.Reader(Capture.find(args[0]).raw(), size -> true)) {
            for (RawLog.Chunk chunk; (chunk = in.next()) != null; ) {
                chunks.add(chunk);
            }
        }
        for (int round = 1; round <= ROUNDS; round++) {
            boolean proxyFirst = round % 2 == 0;
            for (boolean proxied : new boolean[] {proxyFirst, !proxyFirst}) {
                run(chunks, proxied, round);
            }
        }
        System.exit(0);
    }

    private static void run(List<RawLog.Chunk> chunks, boolean proxied, int round) throws Exception {
        try (ServerSocket listener = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            Verify.Recording recording = proxied ? new Verify.Recording("bench-" + round, listener.getLocalPort()) : null;
            Socket client = new Socket(InetAddress.getLoopbackAddress(), proxied ? recording.port : listener.getLocalPort());
            Connection connection = new Connection(client, listener.accept());
            client.setTcpNoDelay(true);
            connection.server.setTcpNoDelay(true);
            byte[] traffic = replay(chunks, connection);
            roundTrips(connection, ROUND_TRIPS, 0);
            long[] fast = roundTrips(connection, ROUND_TRIPS, 0);
            long[] paced = roundTrips(connection, PACED_TRIPS, 1);
            double speed = burst(connection, traffic);
            client.close();
            connection.server.close();
            String text = String.format(Locale.ROOT, "%-7s round trip back to back p50 %5.1f p99 %6.1f us, every ms p50 %5.1f p99 %6.1f us, burst %5.0f MB/s",
                    proxied ? "proxy" : "direct", percentile(fast, 50), percentile(fast, 99), percentile(paced, 50), percentile(paced, 99), speed);
            if (proxied) {
                long start = System.nanoTime();
                recording.awaitEnd();
                text += String.format(Locale.ROOT, ", decoded %.1f s after the end", (System.nanoTime() - start) / 1e9);
                recording.close();
            }
            OUT.println(text);
        }
    }

    /** Chunk by chunk, because the order between the directions matters. Returns the traffic to the client during play. */
    private static byte[] replay(List<RawLog.Chunk> chunks, Connection connection) throws IOException {
        ByteArrayOutputStream traffic = new ByteArrayOutputStream();
        for (RawLog.Chunk chunk : chunks) {
            boolean toClient = chunk.direction() == Direction.TO_CLIENT;
            pass(toClient ? connection.server : connection.client, toClient ? connection.client : connection.server, chunk.data());
            if (toClient) {
                traffic.write(chunk.data());
            }
        }
        return traffic.toByteArray();
    }

    private static void pass(Socket from, Socket to, byte[] data) throws IOException {
        CompletableFuture<Void> sent = CompletableFuture.runAsync(() -> write(from, data));
        to.getInputStream().readNBytes(data.length);
        sent.join();
    }

    private static void write(Socket to, byte[] data) {
        try {
            to.getOutputStream().write(data);
        } catch (IOException e) {
            throw new java.io.UncheckedIOException(e);
        }
    }

    private static byte[] keepAlive(ProtocolInfo.DetailsProvider protocol) {
        int id = TestPlayer.id(protocol, "keep_alive");
        return TestPlayer.frame(ByteBuffer.allocate(1 + Long.BYTES).put((byte) id).putLong(1).array(), true);
    }

    private static long[] roundTrips(Connection connection, int count, long pause) throws Exception {
        byte[] ping = keepAlive(GameProtocols.SERVERBOUND_TEMPLATE);
        byte[] pong = keepAlive(GameProtocols.CLIENTBOUND_TEMPLATE);
        CompletableFuture<Void> echo = CompletableFuture.runAsync(() -> {
            try {
                DataInputStream in = new DataInputStream(connection.server.getInputStream());
                byte[] buffer = new byte[ping.length];
                for (int i = 0; i < count; i++) {
                    in.readFully(buffer);
                    connection.server.getOutputStream().write(pong);
                }
            } catch (IOException e) {
                throw new java.io.UncheckedIOException(e);
            }
        });
        OutputStream out = connection.client.getOutputStream();
        DataInputStream in = new DataInputStream(connection.client.getInputStream());
        long[] times = new long[count];
        for (int i = 0; i < count; i++) {
            long start = System.nanoTime();
            out.write(ping);
            in.readFully(new byte[pong.length]);
            times[i] = System.nanoTime() - start;
            if (pause > 0) {
                Thread.sleep(pause);
            }
        }
        echo.join();
        Arrays.sort(times);
        return times;
    }

    private static double percentile(long[] sorted, int percent) {
        return sorted[(int) ((sorted.length - 1L) * percent / 100)] / 1000.0;
    }

    private static double burst(Connection connection, byte[] data) throws IOException {
        long start = System.nanoTime();
        for (int i = 0; i < BURSTS; i++) {
            pass(connection.server, connection.client, data);
        }
        return BURSTS * data.length / 1e6 / ((System.nanoTime() - start) / 1e9);
    }
}
