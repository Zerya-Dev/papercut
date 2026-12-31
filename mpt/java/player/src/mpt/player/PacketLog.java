package mpt.player;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import net.minecraft.network.protocol.Packet;

/** The names of the packets of one tick, in their order. */
final class PacketLog {
    // Sent by the clock of the machine or of the server process, not by anything a test does.
    private static final Set<String> BY_THE_CLOCK = Set.of("keep_alive", "ping", "set_time", "custom_payload", "bundle");

    // A server without markers never has the log cleared.
    private static final int MOST_RUNS = 10_000;

    private final List<String> names = new ArrayList<>();
    private final List<Integer> times = new ArrayList<>();

    void add(Packet<?> packet) {
        String name = packet.type().id().getPath();
        if (BY_THE_CLOCK.contains(name)) {
            return;
        }
        if (!names.isEmpty() && names.getLast().equals(name)) {
            times.set(times.size() - 1, times.getLast() + 1);
        } else if (names.size() < MOST_RUNS) {
            names.add(name);
            times.add(1);
        }
    }

    List<String> describe() {
        var described = new ArrayList<String>();
        for (int i = 0; i < names.size(); i++) {
            described.add(times.get(i) == 1 ? names.get(i) : names.get(i) + "*" + times.get(i));
        }
        return described;
    }

    void clear() {
        names.clear();
        times.clear();
    }
}
