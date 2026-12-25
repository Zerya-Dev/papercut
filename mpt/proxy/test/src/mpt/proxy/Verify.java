package mpt.proxy;

import io.netty.buffer.ByteBufUtil;
import io.netty.buffer.Unpooled;
import java.io.IOException;
import java.io.PrintStream;
import java.lang.management.ManagementFactory;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.List;
import java.util.Optional;
import java.util.Random;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.network.ConnectionProtocol;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.LastSeenMessages;
import net.minecraft.network.protocol.PacketFlow;
import net.minecraft.network.protocol.game.GameProtocols;
import net.minecraft.network.protocol.game.ServerboundChatCommandPacket;
import net.minecraft.network.protocol.game.ServerboundChatPacket;
import net.minecraft.network.protocol.game.ServerboundClientCommandPacket;
import net.minecraft.network.protocol.game.ServerboundCommandSuggestionPacket;
import net.minecraft.network.protocol.game.ServerboundInteractPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerActionPacket;
import net.minecraft.network.protocol.game.ServerboundSetCreativeModeSlotPacket;
import net.minecraft.network.protocol.game.ServerboundUseItemOnPacket;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.Items;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.Level;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;

/** Proves the proxy against real vanilla. Prints one line per claim and exits with 1 when one does not hold. */
public final class Verify {
    private static final String PLAYER = "Tester";
    private static final int TICKS = 400;
    /** The tick that is looked at. On a busy machine it comes later than its time. */
    private static final int MARKER = 200;
    private static final String FLAT_BLOCK = "3 -60 3";

    private static final List<String> SIGHTS = List.of(
            "gamerule advance_time true", "weather thunder", "time set day", "difficulty hard",
            "summon cow ~2 ~1 ~", "summon pig ~3 ~1 ~ {CustomName:\"Bacon\",Glowing:1b}", "summon villager ~-2 ~1 ~",
            "summon zombie ~4 ~1 ~ {equipment:{mainhand:{id:\"minecraft:iron_sword\"}}}", "summon item ~ ~3 ~ {Item:{id:\"minecraft:diamond\",count:3}}",
            "summon armor_stand ~1 ~ ~1", "summon tnt ~6 ~ ~ {fuse:20}", "summon lightning_bolt ~8 ~ ~", "summon painting ~ ~1 ~3",
            "summon arrow ~ ~5 ~ {Motion:[0.4,0.1,0.0]}", "summon experience_orb ~1 ~1 ~", "summon minecart ~-3 ~1 ~",
            "give @s diamond_sword[enchantments={sharpness:5},custom_name=\"Edge\",lore=[\"one\",\"two\"]]",
            "give @s written_book[written_book_content={title:\"T\",author:\"A\",pages:[\"page\"]}]",
            "give @s filled_map", "give @s firework_rocket[fireworks={flight_duration:1}] 3", "give @s shield",
            "give @s player_head", "give @s potion[potion_contents={potion:\"swiftness\"}]", "clear @s shield",
            "effect give @s speed 5 1", "effect clear @s speed", "xp add @s 5 levels", "damage @s 1 generic",
            "title @s times 1 5 1", "title @s title \"Hello\"", "title @s subtitle \"there\"", "title @s actionbar \"bar\"", "title @s clear",
            "tellraw @s {\"translate\":\"block.minecraft.stone\",\"color\":\"red\",\"hover_event\":{\"action\":\"show_text\",\"value\":\"x\"}}",
            "say hi", "me waves", "bossbar add test:one \"Boss\"", "bossbar set test:one players @s", "bossbar set test:one value 40", "bossbar remove test:one",
            "scoreboard objectives add points dummy", "scoreboard objectives setdisplay sidebar points", "scoreboard players set @s points 3",
            "scoreboard players reset @s points", "team add red", "team join red @s", "team modify red color red",
            "particle dust{color:[1.0,0.0,0.0],scale:1.0} ~ ~1 ~", "particle block{block_state:\"minecraft:stone\"} ~ ~1 ~ 1 1 1 0 20",
            "playsound entity.cat.ambient master @s", "stopsound @s", "advancement grant @s everything", "recipe give @s *",
            "worldborder set 1000 1", "worldborder center 5 5", "worldborder warning distance 3", "attribute @s max_health base set 30",
            "setblock ~2 ~3 ~2 chest", "setblock ~2 ~4 ~2 oak_sign", "setblock ~3 ~3 ~2 water", "fill ~5 ~5 ~5 ~8 ~6 ~8 glowstone",
            "setblock ~4 ~3 ~2 spawner{SpawnData:{entity:{id:\"minecraft:pig\"}}}", "setblock ~2 ~4 ~3 note_block", "setblock ~2 ~3 ~3 redstone_block",
            "fillbiome ~ ~ ~ ~4 ~4 ~4 desert", "spawnpoint @s ~ ~ ~", "tick rate 20", "tick freeze", "tick unfreeze", "gamemode survival @s",
            "gamemode creative @s", "item replace entity @s armor.head with diamond_helmet", "ride @n[type=pig] mount @n[type=cow]",
            "rotate @s 90 0", "tp @s ~10 ~ ~10", "waypoint list", "dialog show @s server_links", "dialog clear @s",
            "execute in the_nether run tp @s 0 100 0", "execute in overworld run tp @s 0 100 0", "kill @e[type=cow]");

    private static final int MAX_SERVERS = 2;

    // Mojang's start-up replaces System.out with a logger.
    private static final PrintStream OUT = System.out;
    private static final Path CAPTURES = Capture.HOME;
    private static final ExecutorService SERVERS = Executors.newFixedThreadPool(MAX_SERVERS);
    private static int failures;

    public static void main(String[] args) throws Exception {
        Registries.loadMinecraft();
        Path work = CAPTURES.resolveSibling("servers");
        long start = System.nanoTime();
        attempt(Verify::garbage);
        var everything = server(() -> everything(work.resolve("everything")));
        var driver = server(Verify::driver);
        var a = server(() -> scene(work.resolve("a"), "scene-a", "stone"));
        var b = server(() -> scene(work.resolve("b"), "scene-b", "stone"));
        var c = server(() -> scene(work.resolve("c"), "scene-c", "gold_block"));
        var questions = everything.thenRunAsync(() -> attempt(Verify::questions));
        CompletableFuture.allOf(a, b, c).join();
        attempt(Verify::comparisons);
        CompletableFuture.allOf(questions, driver).join();
        OUT.printf("%s in %.0f s%n", failures == 0 ? "all claims hold" : failures + " claims do NOT hold", (System.nanoTime() - start) / 1e9);
        System.exit(failures == 0 ? 0 : 1);
    }

    /** The order of the calls is the order of the starts. */
    private static CompletableFuture<Void> server(Task task) {
        return CompletableFuture.runAsync(() -> attempt(task), SERVERS);
    }

    private interface Task {
        void run() throws Exception;
    }

    private static Void attempt(Task task) {
        try {
            task.run();
        } catch (Exception e) {
            check(false, "finished without an exception");
            e.printStackTrace(OUT);
        }
        return null;
    }

    private static synchronized void check(boolean holds, String claim) {
        failures += holds ? 0 : 1;
        OUT.println((holds ? "ok    " : "FAIL  ") + claim);
    }

    // ---- bytes that are not Minecraft, and a capture that cannot be written

    private static void garbage() throws Exception {
        byte[] data = new byte[8 << 20];
        new Random(1).nextBytes(data);
        try (ServerSocket echo = echo(); Recording recording = new Recording("garbage", echo.getLocalPort())) {
            check(Arrays.equals(data, exchange(recording.port, data)), "8 MiB of random bytes pass in both directions unchanged");
            recording.process.destroy();
            recording.awaitEnd();
            List<String> lines = cli(0, "list", "garbage/1", "--errors");
            check(lines.stream().anyMatch(line -> line.contains("PROBLEM")) && Files.readString(Capture.of(CAPTURES.resolve("garbage"), 1).lines())
                    .contains("\"end\":"), "they are reported, and an interrupted recording is complete:" + lines.getLast().stripTrailing());
        }
        try (ServerSocket echo = echo()) {
            Tap[] tap = {null};
            Proxy proxy = new Proxy(InetAddress.getLoopbackAddress(), 0, new InetSocketAddress(InetAddress.getLoopbackAddress(), echo.getLocalPort()),
                    new Proxy.Connections() {
                        @Override
                        public Tap opened(int number) {
                            return tap[0] = new Tap(Path.of("/nowhere/1.raw"));
                        }

                        @Override
                        public void closed(int number, Tap tap) {}

                        @Override
                        public void failed(int number, String reason) {}
                    });
            Thread.ofPlatform().daemon().start(() -> attempt(proxy::run));
            check(Arrays.equals(data, exchange(proxy.port(), data)) && tap[0].failure() != null, "without a disk bytes still pass: " + tap[0].failure());
        }
    }

    private static ServerSocket echo() throws IOException {
        ServerSocket listener = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
        Thread.ofPlatform().daemon().start(() -> attempt(() -> {
            try (Socket socket = listener.accept()) {
                socket.getInputStream().transferTo(socket.getOutputStream());
            }
        }));
        return listener;
    }

    private static byte[] exchange(int port, byte[] data) throws Exception {
        try (Socket socket = new Socket(InetAddress.getLoopbackAddress(), port)) {
            Thread writer = Thread.ofPlatform().start(() -> attempt(() -> {
                socket.getOutputStream().write(data);
                socket.shutdownOutput();
            }));
            byte[] answer = socket.getInputStream().readAllBytes();
            writer.join();
            return answer;
        }
    }

    // ---- everything a normal world and many commands send, with broken packets in between

    private static void everything(Path folder) throws Exception {
        try (Vanilla vanilla = new Vanilla(folder, "view-distance=8", "op-permission-level=4")) {
            vanilla.awaitStart();
            Relay outside = new Relay(vanilla.port);
            try (Recording recording = new Recording("everything", outside.port())) {
                Relay inside = new Relay(recording.port);
                CompletableFuture<List<String>> live;
                try (TestPlayer player = new TestPlayer(inside.port(), PLAYER, false)) {
                    player.await("chunks", () -> player.playing && player.chunks >= 100);
                    vanilla.run("op " + PLAYER, "Made " + PLAYER);
                    live = CompletableFuture.supplyAsync(() -> lines(0, "live", "everything", "--name", "system_chat"));
                    long start = System.nanoTime();
                    breakThings(player, outside);
                    look(vanilla, player);
                    int ticks = 0;
                    for (; ticks <= MARKER || (System.nanoTime() - start) / 50_000_000 < TICKS; ticks++) {
                        player.move(0, 0, 0.2);
                        outside.add(tickMarker(ticks + 1));
                        TestPlayer.sleep(50);
                    }
                    player.await("the added packets are through", outside::idle);
                    check(player.failure == null && player.playing, "the client stayed connected for " + (System.nanoTime() - start) / 50_000_000
                            + " ticks after the broken packets, " + player.chunks + " chunks, " + player.unreadable + " unreadable packets");
                }
                for (mpt.proxy.Direction direction : mpt.proxy.Direction.values()) {
                    String in = inside.result(direction);
                    String out = outside.result(direction);
                    check(in.equals(out), direction.label + " is identical on both sides of the proxy: " + in + (in.equals(out) ? "" : " and " + out));
                }
                recording.awaitEnd();
                List<String> seen = live.join();
                check(seen.size() > 50 && seen.getLast().startsWith("ended: "), "live showed " + (seen.size() - 2) + " chat packets and stopped at the end");
            }
        }
    }

    private static void questions() throws Exception {
        String totals = lastLine(cli(0, "count", "everything"));
        List<String> errors = cli(0, "list", "everything", "--errors", "--limit", "20");
        errors.stream().skip(1).forEach(line -> OUT.println("      " + line));
        check(errors.size() == 1 + 5, "exactly the 5 broken packets are reported, of all packets: " + totals.strip());
        List<String> tick = cli(0, "list", "everything", "--tick", String.valueOf(MARKER), "--dir", "s>c", "--limit", "1000");
        check(tick.getLast().contains("tick=" + MARKER) && tick.stream().filter(line -> line.contains("mpt:tick")).count() == 1,
                "mpt:tick splits the stream: tick " + MARKER + " has " + (tick.size() - 1) + " packets and ends with its marker");
        List<String> types = cli(0, "count", "everything", "--phase", "play");
        check(types.size() > 90, "play packet types seen: " + (types.size() - 2));
        String known = String.join(" ", types);
        List<String> missing = Session.NAMES.get(ConnectionProtocol.PLAY).get(PacketFlow.CLIENTBOUND).values().stream().sorted()
                .filter(name -> !known.contains("s>c " + name)).toList();
        OUT.println("note  " + missing.size() + " play packets to the client did not occur: " + String.join(" ", missing));
        String again = cli(1, "decode", "everything").getFirst();
        check(again.contains(" 5 errors"), "raw bytes decode again: " + again);
    }

    private static void breakThings(TestPlayer player, Relay outside) {
        byte[] update = {(byte) 0x08, 1, 2, 3};
        outside.add(TestPlayer.frame(update, true));
        outside.add(TestPlayer.frame(new byte[] {(byte) 0xff, 0x7f, 9, 9}, true));
        byte[] zlib = TestPlayer.frame(new byte[1000], true);
        Arrays.fill(zlib, 5, zlib.length, (byte) 0x55);
        outside.add(zlib);
        for (byte[] packet : List.of(new byte[] {(byte) 0xff, 0x7f, 1}, new byte[] {0x05, 0x7f, 'h', 'i'})) {
            byte[] frame = TestPlayer.frame(packet, true);
            outside.remove(frame);
            player.sendFrame(frame);
        }
    }

    private static byte[] tickMarker(long tick) {
        FriendlyByteBuf buffer = new FriendlyByteBuf(Unpooled.buffer());
        buffer.writeVarInt(TestPlayer.id(GameProtocols.CLIENTBOUND_TEMPLATE, "custom_payload")).writeUtf(Session.TICK_CHANNEL).writeLong(tick);
        return TestPlayer.frame(ByteBufUtil.getBytes(buffer), true);
    }

    private static void look(Vanilla vanilla, TestPlayer player) throws IOException {
        int from = vanilla.position();
        for (String command : SIGHTS) {
            vanilla.write("execute as " + PLAYER + " at @s run " + command);
            TestPlayer.sleep(60);
        }
        vanilla.run("list", "players online");
        List<String> refused = vanilla.outputSince(from).stream().filter(line -> line.contains("<--[HERE]") || line.contains("Unknown")).toList();
        touch(vanilla, player);
        refused.forEach(line -> OUT.println("note  vanilla refused: " + line));
    }

    /** Windows, trades, chat, death and another player: what a player sees only when it acts. */
    private static void touch(Vanilla vanilla, TestPlayer player) throws IOException {
        String as = "execute as " + PLAYER + " at @s run ";
        // Vanilla never shows an entity that stood still since before its chunk was sent.
        List<ChunkPos> near = ChunkPos.rangeClosed(new ChunkPos(0, 0), 1).toList();
        player.await("the chunks around", () -> player.dimension == Level.OVERWORLD && player.around.containsAll(near));
        vanilla.write("fill -4 99 -4 4 99 4 stone");
        player.villager = -1;
        List<String> blocks = List.of("chest", "furnace", "oak_sign", "crafting_table", "loom", "stonecutter");
        for (int i = 0; i < blocks.size(); i++) {
            vanilla.write("setblock " + (i - 3) + " 100 3 " + blocks.get(i));
        }
        vanilla.write("item replace block -2 100 3 container.0 with raw_iron 5");
        vanilla.write("item replace block -2 100 3 container.1 with coal 5");
        vanilla.write("summon villager 0 100 -2 {NoAI:1b,VillagerData:{profession:\"minecraft:farmer\",level:1}}");
        player.await("the villager", () -> player.villager >= 0);
        for (int i = 0; i < blocks.size(); i++) {
            use(player, new BlockPos(i - 3, 100, 3));
            TestPlayer.sleep(150);
        }
        player.send(new ServerboundInteractPacket(player.villager, InteractionHand.MAIN_HAND, Vec3.ZERO, false));
        player.send(new ServerboundChatPacket("hello", Instant.now(), 0, Optional.empty(), new LastSeenMessages.Update(0, new BitSet(), (byte) 0)));
        player.send(new ServerboundCommandSuggestionPacket(1, "/time s"));
        player.send(new ServerboundClientCommandPacket(ServerboundClientCommandPacket.Action.REQUEST_STATS));
        try (TestPlayer other = new TestPlayer(vanilla.port, "Other", true)) {
            other.await("the other player", () -> other.playing);
        }
        for (String command : List.of("damage @s 1 cactus by @n[type=villager]", "gamemode spectator @s", "spectate @n[type=villager] @s", "spectate",
                "gamemode survival @s", "worldborder warning time 5", "kill @s")) {
            vanilla.write(as + command);
            TestPlayer.sleep(100);
        }
        player.send(new ServerboundClientCommandPacket(ServerboundClientCommandPacket.Action.PERFORM_RESPAWN));
        TestPlayer.sleep(500);
    }

    // ---- MPT's own driver and test player

    private static void driver() throws Exception {
        Process process = new ProcessBuilder(System.getProperty("mpt.driver-check")).redirectErrorStream(true).start();
        List<String> lines = process.inputReader().readAllLines();
        synchronized (Verify.class) {
            lines.forEach(OUT::println);
        }
        check(process.waitFor() == 0, "the proxy works with the driver and the test player of MPT");
    }

    // ---- the same scene again and with one other block

    private static void scene(Path folder, String name, String block) throws Exception {
        try (Vanilla vanilla = new Vanilla(folder, "level-type=flat", "view-distance=4", "difficulty=peaceful")) {
            vanilla.awaitStart();
            for (String rule : List.of("spawn_mobs false", "advance_time false", "advance_weather false", "respawn_radius 0", "random_tick_speed 0")) {
                vanilla.run("gamerule " + rule, "Gamerule|now set");
            }
            vanilla.run("setworldspawn 0 -60 0", "Set the world spawn");
            vanilla.run("forceload add -32 -32 32 32", "Marked|force");
            for (String command : List.of("setblock " + FLAT_BLOCK + " " + block, "setblock 2 -60 0 stone",
                    "setblock 2 -59 0 lever[face=floor]", "setblock 3 -60 0 redstone_lamp")) {
                TestPlayer.sleep(50);
                vanilla.run(command, "Changed the block");
            }
            try (Recording recording = new Recording(name, vanilla.port)) {
                askStatus(recording.port);
                try (TestPlayer player = new TestPlayer(recording.port, PLAYER, true)) {
                    player.await("chunks", () -> player.playing && player.chunks >= 81);
                    BlockPos lever = new BlockPos(2, -59, 0);
                    use(player, lever);
                    use(player, lever);
                    player.send(new ServerboundSetCreativeModeSlotPacket(36, new ItemStack(Items.OAK_PLANKS)));
                    BlockPos ground = new BlockPos(1, -61, 2);
                    use(player, ground);
                    int number = player.nextSequence();
                    player.send(new ServerboundPlayerActionPacket(ServerboundPlayerActionPacket.Action.START_DESTROY_BLOCK, ground.above(), Direction.UP, number));
                    player.awaitAck(number);
                    player.send(new ServerboundChatCommandPacket("help"));
                    TestPlayer.sleep(1000);
                }
                recording.awaitEnd();
            }
        }
    }

    /** What a client does for its server list, on a connection of its own. */
    private static void askStatus(int port) throws IOException {
        try (Socket socket = new Socket(InetAddress.getLoopbackAddress(), port)) {
            FriendlyByteBuf hello = new FriendlyByteBuf(Unpooled.buffer());
            hello.writeVarInt(0).writeVarInt(SharedConstants.getProtocolVersion()).writeUtf("localhost").writeShort(port).writeVarInt(1);
            socket.getOutputStream().write(TestPlayer.frame(ByteBufUtil.getBytes(hello), false));
            socket.getOutputStream().write(TestPlayer.frame(new byte[] {0}, false));
            socket.getInputStream().read();
        }
    }

    private static void use(TestPlayer player, BlockPos pos) {
        int number = player.nextSequence();
        BlockHitResult hit = new BlockHitResult(Vec3.atCenterOf(pos), Direction.UP, pos, false);
        player.send(new ServerboundUseItemOnPacket(InteractionHand.MAIN_HAND, hit, number));
        player.awaitAck(number);
    }

    private static void comparisons() throws Exception {
        check(Files.readString(CAPTURES.resolve("scene-a.log")).contains("status/status_response"),
                "a status request is a connection of its own, and record --live prints it");
        List<String> same = cli(-1, "compare", "scene-a", "scene-b");
        same.forEach(line -> OUT.println("      " + line));
        check(same.stream().anyMatch(line -> line.startsWith("no difference")), "two runs of one scene do not differ");
        List<String> changed = cli(-1, "compare", "scene-a", "scene-c");
        changed.forEach(line -> OUT.println("      " + line));
        String expected = " at " + FLAT_BLOCK + ": stone -> gold_block";
        check(changed.stream().anyMatch(line -> line.startsWith("1 difference,")) && changed.get(1).endsWith(expected)
                && changed.get(2).startsWith("     just proxy show "), "a scene with one other block differs in exactly that block");
        List<String> strict = cli(-1, "compare", "scene-a", "scene-b", "--strict", "--limit", "0");
        check(strict.stream().noneMatch(line -> line.startsWith("no difference")), "without the rules they do differ: " + strict.get(1));
    }

    // ---- the real command line, as a separate process

    private static List<String> command(String... args) {
        List<String> command = new ArrayList<>(List.of(System.getProperty("java.home") + "/bin/java"));
        command.addAll(ManagementFactory.getRuntimeMXBean().getInputArguments());
        command.addAll(List.of("-cp", System.getProperty("java.class.path"), "mpt.proxy.Main"));
        command.addAll(List.of(args));
        return command;
    }

    /** `code` is the expected exit code, or -1 for any. */
    private static List<String> cli(int code, String... args) throws Exception {
        Process process = new ProcessBuilder(command(args)).redirectErrorStream(true).start();
        List<String> lines = process.inputReader().readAllLines();
        int actual = process.waitFor();
        if (code >= 0 && actual != code) {
            check(false, String.join(" ", args) + " exited with " + actual + ": " + String.join("\n", lines));
        }
        return lines;
    }

    private static List<String> lines(int code, String... args) {
        try {
            return cli(code, args);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String lastLine(List<String> lines) {
        return lines.getLast();
    }

    /** The proxy itself, started like a user would. */
    static final class Recording implements AutoCloseable {
        final int port;
        private final Process process;

        Recording(String name, int server) throws Exception {
            Path ready = Files.createDirectories(CAPTURES).resolve(name + ".port");
            process = new ProcessBuilder(command("record", "127.0.0.1:" + server, name, "--ready", ready.toString(), "--once", "--live", "--name", "status_*"))
                    .redirectErrorStream(true).redirectOutput(CAPTURES.resolve(name + ".log").toFile()).start();
            Runtime.getRuntime().addShutdownHook(new Thread(process::destroyForcibly));
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(90);
            while (!Files.exists(ready)) {
                if (!process.isAlive() || System.nanoTime() > deadline) {
                    throw new IllegalStateException("the proxy did not start: " + Files.readString(CAPTURES.resolve(name + ".log")));
                }
                TestPlayer.sleep(5);
            }
            port = Integer.parseInt(Files.readString(ready).strip());
        }

        void awaitEnd() throws InterruptedException {
            if (!process.waitFor(60, TimeUnit.SECONDS)) {
                throw new IllegalStateException("the proxy did not finish decoding");
            }
        }

        @Override
        public void close() {
            process.destroyForcibly();
        }
    }
}
