package mpt.proxy;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;

/** Forwards bytes between clients and one server, and hands copies to a tap. */
final class Proxy {
    private static final int BUFFER = 1 << 16;
    private static final int CONNECT_TIMEOUT_MILLIS = 10_000;

    interface Connections {
        /** Null forwards without looking. */
        Tap opened(int number);

        void closed(int number, Tap tap);

        void failed(int number, String reason);
    }

    private final ServerSocket listener;
    private final InetSocketAddress server;
    private final Connections connections;
    private final AtomicInteger count = new AtomicInteger();

    Proxy(InetAddress address, int port, InetSocketAddress server, Connections connections) throws IOException {
        this.listener = new ServerSocket(port, 50, address);
        this.server = server;
        this.connections = connections;
    }

    int port() {
        return listener.getLocalPort();
    }

    void run() throws IOException {
        while (true) {
            Socket client = listener.accept();
            int number = count.incrementAndGet();
            Thread.ofPlatform().daemon().name("connection-" + number).start(() -> serve(client, number));
        }
    }

    private void serve(Socket client, int number) {
        Tap tap = null;
        try (client; Socket upstream = new Socket()) {
            upstream.connect(server, CONNECT_TIMEOUT_MILLIS);
            client.setTcpNoDelay(true);
            upstream.setTcpNoDelay(true);
            tap = connections.opened(number);
            Tap shared = tap;
            Thread back = Thread.ofPlatform().daemon().name("to-client-" + number)
                    .start(() -> pump(upstream, client, Direction.TO_CLIENT, shared));
            pump(client, upstream, Direction.TO_SERVER, tap);
            back.join();
        } catch (IOException e) {
            connections.failed(number, "cannot reach " + server + ": " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            if (tap != null) {
                tap.finish();
                connections.closed(number, tap);
            }
        }
    }

    private static void pump(Socket from, Socket to, Direction direction, Tap tap) {
        try {
            InputStream in = from.getInputStream();
            OutputStream out = to.getOutputStream();
            byte[] buffer = new byte[BUFFER];
            for (int count; (count = in.read(buffer)) > 0; ) {
                // The copy comes first, so an answer can never be recorded before what caused it.
                if (tap != null) {
                    tap.offer(direction, Arrays.copyOf(buffer, count));
                }
                out.write(buffer, 0, count);
            }
            to.shutdownOutput();
        } catch (IOException e) {
            closeQuietly(from);
            closeQuietly(to);
        }
    }

    private static void closeQuietly(Socket socket) {
        try {
            socket.close();
        } catch (IOException ignored) {
            // Nothing is left to do with a socket that cannot be closed.
        }
    }
}
