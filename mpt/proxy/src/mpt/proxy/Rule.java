package mpt.proxy;

import java.util.Arrays;

/** What a comparison ignores, because two correct servers, or two runs of one, may differ in it. */
enum Rule {
    KEEP_ALIVE("keep_alive, ping, pong and the latency in the player list are left out: they follow the clock, not ticks"),
    TIME("set_time is left out: it holds the age of the world and comes at any point within a second"),
    MARKERS("mpt:tick markers are left out: the tick of each packet is compared instead, when both captures have markers"),
    REAL_TIME("the date on which an advancement was reached is left out"),
    ADDRESS("the address and port that the client asked for are left out"),
    BRAND("the brand of either side and the session id of the server are left out: they name a program or a run"),
    ENTITY_IDS("entity ids and uuids become names such as cow#1, counted per type in the order of appearance;"
            + " the player is self, and other players go by their name"),
    TELEPORT_IDS("teleport ids are numbered in the order of appearance"),
    ACTION_IDS("the numbers of clicks and their acknowledgements are numbered in the order of appearance"),
    WINDOW_IDS("window ids are numbered in the order of appearance, and window state ids are left out"),
    RANDOM_SEEDS("the seed of a sound is left out: it only picks one of its variants"),
    RANDOM_PITCHES("the pitch of pistons, doors, trapdoors and gates becomes the word random if it lies where vanilla draws it"),
    CHUNK_BATCHES("chunk_batch_* packets are left out: the size of a batch follows the speed of the connection"),
    HASH_ORDER("the advancements, or attributes, in one packet are sorted by name: vanilla sends them in the order of a hash set"),
    COMMAND_ORDER("commands are compared as a tree by name: vanilla numbers some of them in the order of a hash map"),
    BLOCK_BATCHES("section_blocks_update is compared as one block_update per block"),
    PLAYER_BATCHES("player_info_update is compared as one per player, so an empty one counts as nothing"),
    TEXTS("texts are compared as they read: how their parts are nested, and what a click or the mouse over them does, is left out"),
    BUNDLES("bundle_delimiter is left out"),
    CLIENT_TIMING("client_tick_end, player_loaded, and moves of the client that repeat its last position, are left out"),
    STREAM_ORDER("only the order inside one stream counts: a block, a chunk, an entity, or else one packet type; phases before play"
            + " are one stream each");

    final String description;

    Rule(String description) {
        this.description = description;
    }

    String label() {
        return name().toLowerCase(java.util.Locale.ROOT).replace('_', '-');
    }

    static Rule of(String label) {
        return Arrays.stream(values()).filter(rule -> rule.label().equals(label)).findFirst()
                .orElseThrow(() -> new UsageError("no rule " + label + ", see compare --rules"));
    }
}
