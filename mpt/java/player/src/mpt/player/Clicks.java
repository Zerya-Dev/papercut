package mpt.player;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.util.List;
import java.util.TreeMap;
import java.util.function.Consumer;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;

/** The clicks that the server has not acknowledged. Until then a real client shows its own guess about their blocks. */
final class Clicks {
    /** `places` are the blocks that the click may change, the clicked one first. */
    private record Click(String action, List<BlockPos> places) {}

    private final Consumer<JsonObject> probes;
    private final Faults faults;
    private final TreeMap<Integer, Click> open = new TreeMap<>();
    private int last;

    Clicks(Consumer<JsonObject> probes, Faults faults) {
        this.probes = probes;
        this.faults = faults;
    }

    /** Returns the number of this click for its packet. */
    int next(String action, BlockPos... places) {
        open.put(++last, new Click(action, List.of(places)));
        return last;
    }

    /** One answer stands for all clicks up to this number. From then on the client believes the blocks it was told. */
    void acknowledged(int number, Chunks chunks) {
        if (number > last) {
            faults.add("click " + number + " was acknowledged, and there were only " + last);
        }
        var answered = open.headMap(number, true);
        answered.values().forEach(click -> report(click, chunks));
        answered.clear();
    }

    void forget() {
        open.clear();
    }

    private void report(Click click, Chunks chunks) {
        var probe = new JsonObject();
        probe.addProperty("kind", "acknowledged");
        probe.addProperty("action", click.action);
        if (!click.places.isEmpty()) {
            BlockPos at = click.places.getFirst();
            var pos = new JsonArray();
            List.of(at.getX(), at.getY(), at.getZ()).forEach(pos::add);
            probe.add("pos", pos);
        }
        var states = new JsonArray();
        for (BlockPos place : click.places) {
            BlockState state = chunks.get(place);
            states.add(state == null ? "unknown" : Chunks.describe(state));
        }
        probe.add("states", states);
        probes.accept(probe);
    }
}
