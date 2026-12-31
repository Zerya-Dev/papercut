package mpt.player;

import com.google.gson.JsonObject;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.function.LongSupplier;
import net.minecraft.core.BlockPos;

/** What the player saw, cut into ticks by the markers. Used only on the player's network thread. */
final class Observations {
    /** Far above what a scene shows between two markers, far below what fills the heap. */
    private static final int ROOM = 200_000;

    /** With `left` a chunk with this block went away, otherwise the block changed beside a chunk that is not there. */
    record LostSight(long tick, int[] pos, boolean left) {}

    record Observed(long sent, List<JsonObject> events, List<JsonObject> probes, LostSight outOfSight) {}

    private record Tick(long number, List<JsonObject> events, List<JsonObject> probes) {}

    private record Waiting(long tick, CompletableFuture<Observed> answer) {}

    private final Deque<Tick> finished = new ArrayDeque<>();
    private final Deque<Waiting> waiting = new ArrayDeque<>();
    private final LongSupplier sent;
    private List<JsonObject> current = new ArrayList<>();
    private List<JsonObject> probes = new ArrayList<>();
    private long lastTick;
    private JsonObject lost;
    private LostSight lostSight;
    private int held;
    private boolean full;

    Observations(LongSupplier sent) {
        this.sent = sent;
    }

    void add(JsonObject event) {
        keep(current, event);
    }

    void probe(JsonObject probe) {
        keep(probes, probe);
    }

    /** No server has to send markers, so what waits for them has a limit. A marker 0 starts again. */
    boolean isFull() {
        return full;
    }

    private void keep(List<JsonObject> kept, JsonObject told) {
        if (full) {
            return;
        }
        kept.add(told);
        if (++held > ROOM) {
            full = true;
            finished.clear();
            current = new ArrayList<>();
            probes = new ArrayList<>();
            held = 0;
            answerWaiting();
        }
    }

    void losesSight(BlockPos pos, boolean left) {
        if (lostSight == null) {
            lostSight = new LostSight(lastTick + 1, new int[] {pos.getX(), pos.getY(), pos.getZ()}, left);
        }
    }

    void tickEnded(long number) {
        if (number == 0) {
            full = false;
        }
        finish(number);
        lastTick = number;
        answerWaiting();
    }

    void lost(String reason) {
        lost = new JsonObject();
        lost.addProperty("kind", "disconnect");
        lost.addProperty("reason", reason);
        finish(lastTick + 1);
        answerWaiting();
    }

    boolean isLost() {
        return lost != null;
    }

    void observe(long tick, CompletableFuture<Observed> answer) {
        waiting.add(new Waiting(tick, answer));
        answerWaiting();
    }

    private void finish(long number) {
        current.forEach(event -> event.addProperty("tick", number));
        probes.forEach(probe -> probe.addProperty("tick", number));
        finished.add(new Tick(number, current, probes));
        current = new ArrayList<>();
        probes = new ArrayList<>();
    }

    private void answerWaiting() {
        while (!waiting.isEmpty()) {
            Waiting next = waiting.peek();
            // Tick 0 may be asked for before its marker ends what was too much.
            if (full && next.tick != 0 && lost == null) {
                waiting.remove();
                next.answer.completeExceptionally(RequestError.invalid("this world is too full for observe"));
                continue;
            }
            boolean seen = finished.stream().anyMatch(tick -> tick.number == next.tick);
            if (!seen && lost == null) {
                return;
            }
            waiting.remove();
            next.answer.complete(take(next.tick, seen));
        }
    }

    private Observed take(long tick, boolean seen) {
        List<JsonObject> events = new ArrayList<>();
        List<JsonObject> probes = new ArrayList<>();
        while (!finished.isEmpty()) {
            Tick next = finished.remove();
            held -= next.events.size() + next.probes.size();
            events.addAll(next.events);
            probes.addAll(next.probes);
            if (seen && next.number == tick) {
                break;
            }
        }
        if (lost != null && finished.isEmpty()) {
            lost.addProperty("tick", lastTick + 1);
            events.add(lost);
        }
        var observed = new Observed(sent.getAsLong(), events, probes, lostSight);
        lostSight = null;
        return observed;
    }
}
