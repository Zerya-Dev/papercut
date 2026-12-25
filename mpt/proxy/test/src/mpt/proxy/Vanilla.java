package mpt.proxy;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** A vanilla server in its own folder, driven through its console. The caller has checked the EULA. */
final class Vanilla implements AutoCloseable {
    private static final int START_SECONDS = 90;

    final int port;
    private final Process process;
    private final Writer console;
    private final List<String> output = new CopyOnWriteArrayList<>();

    Vanilla(Path folder, String... properties) throws IOException {
        try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            port = free.getLocalPort();
        }
        Files.createDirectories(folder);
        Files.writeString(folder.resolve("eula.txt"), "eula=true\n");
        Files.writeString(folder.resolve("server.properties"), String.join("\n", """
                online-mode=false
                server-ip=127.0.0.1
                server-port=%d
                white-list=false
                enforce-whitelist=false
                spawn-protection=0
                level-seed=1
                gamemode=creative
                force-gamemode=true
                """.formatted(port), String.join("\n", properties)));
        process = new ProcessBuilder(System.getProperty("java.home") + "/bin/java", "-Xmx2G", "-cp", System.getProperty("java.class.path"),
                "net.minecraft.server.Main", "nogui").directory(folder.toFile()).redirectErrorStream(true).start();
        Runtime.getRuntime().addShutdownHook(new Thread(process::destroyForcibly));
        console = new OutputStreamWriter(process.getOutputStream());
        BufferedReader lines = process.inputReader();
        Thread.ofPlatform().daemon().start(() -> lines.lines().forEach(output::add));
    }

    void awaitStart() {
        await(0, "Done \\(");
    }

    /** Runs a console command and returns the line that matches. */
    String run(String command, String answer) throws IOException {
        int from = output.size();
        write(command);
        return await(from, answer);
    }

    void write(String command) throws IOException {
        console.write(command + "\n");
        console.flush();
    }

    List<String> outputSince(int from) {
        return output.subList(from, output.size());
    }

    int position() {
        return output.size();
    }

    private String await(int from, String regex) {
        Pattern pattern = Pattern.compile(regex);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(START_SECONDS);
        for (int i = from; System.nanoTime() < deadline; ) {
            if (i < output.size()) {
                String line = output.get(i++);
                if (pattern.matcher(line).find()) {
                    return line;
                }
            } else if (!process.isAlive()) {
                break;
            } else {
                TestPlayer.sleep(5);
            }
        }
        throw new IllegalStateException("vanilla never said \"" + regex + "\", its last lines:\n"
                + String.join("\n", output.subList(Math.max(0, output.size() - 15), output.size())));
    }

    @Override
    public void close() {
        process.destroyForcibly().onExit().join();
    }
}
