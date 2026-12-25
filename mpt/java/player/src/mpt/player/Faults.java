package mpt.player;

import java.util.ArrayList;
import java.util.List;

/** What the server did against the rules of the protocol although it could be read, since the last reset. */
final class Faults {
    private static final int MOST = 20;

    private final List<String> found = new ArrayList<>();

    void add(String fault) {
        if (found.size() < MOST) {
            found.add(fault);
        }
    }

    void startAgain() {
        found.clear();
    }

    List<String> found() {
        return List.copyOf(found);
    }
}
