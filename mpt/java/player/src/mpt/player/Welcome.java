package mpt.player;

import java.util.List;
import java.util.Map;

/** What the server said to this player before the first tick in the world. */
final class Welcome {
    String uuid;
    /** Null if the packets are not compressed. */
    Integer compression;
    /** The data packs whose contents the server may leave out. */
    List<String> knownPacks = List.of();
    /** How many entries and tags came for each registry, and a hash of their names in order. */
    Map<String, String> registries = Map.of();
    String dimension;
    String gameMode;
    double[] pos;
    float yaw;
    float pitch;
}
