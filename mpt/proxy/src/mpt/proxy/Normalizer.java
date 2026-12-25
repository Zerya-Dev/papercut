package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.regex.Pattern;

/** Applies the rules of a comparison to the packets of one capture, in order. */
final class Normalizer {
    /** One comparable packet, or one block out of a packet with many. Those that are not `wanted` did not pass the filter. */
    record Event(String stream, String dir, String name, JsonElement data, Long tick, int number, boolean wanted) {
        String key() {
            return name + data;
        }
    }

    private static final Set<String> CLOCK = Set.of("keep_alive", "ping", "pong", "ping_request", "pong_response");
    private static final Set<String> BATCHES = Set.of("chunk_batch_start", "chunk_batch_finished", "chunk_batch_received");
    private static final Set<String> ENTITY_FIELDS = Set.of("entityId", "entityIds", "vehicle", "passengers", "sourceId", "destId",
            "cameraId", "entity", "sourceCauseId", "sourceDirectId", "spectateEntityId", "playerId", "itemId");
    private static final Set<String> ENTITY_IN_ID = Set.of("add_entity", "teleport_entity", "entity_position_sync", "animate",
            "hurt_animation", "set_entity_data", "set_entity_motion", "add_entity_motion", "projectile_power", "sound_entity",
            "block_destruction", "player_command", "pick_item_from_entity");
    private static final Pattern OPENING = Pattern.compile("block\\.(\\w+_)?(door|trapdoor|fence_gate)\\.(open|close)");
    private static final String PLAYER = "player:";
    private static final List<String> MOVE_FIELDS = List.of("x", "y", "z", "yRot", "xRot");

    private final Set<Rule> rules;
    private final Options.Filter filter;
    private final Consumer<Event> out;
    private final Map<Rule, Integer> leftOut = new EnumMap<>(Rule.class);
    private final Map<Integer, String> entities = new HashMap<>();
    private final Map<String, String> playerNames = new HashMap<>();
    private final Map<String, Integer> entityCounts = new HashMap<>();
    private final Map<Integer, Integer> teleports = new HashMap<>();
    private final Map<Integer, Integer> actions = new HashMap<>();
    private final Map<Integer, Integer> windows = new HashMap<>();
    private final Map<String, JsonElement> lastMove = new HashMap<>();
    private boolean wanted;
    private int reset;

    /** Packets outside the filter are read too, because they name entities, and one that is missing may be among them. */
    Normalizer(Set<Rule> rules, Options.Filter filter, Consumer<Event> out) {
        this.rules = rules;
        this.filter = filter;
        this.out = out;
    }

    Map<Rule, Integer> leftOut() {
        return leftOut;
    }

    void add(Capture.Line line) {
        wanted = filter.matches(line);
        if (line.reset() != reset) {
            reset = line.reset();
            startAnew();
        }
        String name = line.text("name");
        JsonElement data = line.data() == null ? new JsonPrimitive("undecoded: " + line.text("error") + " " + line.text("head")) : line.data();
        if (data instanceof JsonObject object) {
            Rule dropped = drop(line.text("dir"), name, object);
            if (dropped != null) {
                if (wanted) {
                    leftOut.merge(dropped, 1, Integer::sum);
                }
                return;
            }
            rewrite(name, object);
            if (rules.contains(Rule.TEXTS)) {
                boolean[] hidden = {false};
                Texts.simplify(object, () -> hidden[0] = true);
                if (hidden[0] && wanted) {
                    leftOut.merge(Rule.TEXTS, 1, Integer::sum);
                }
            }
            if (rules.contains(Rule.COMMAND_ORDER) && name.equals("commands")) {
                emit(line, name, CommandTree.byName(object));
                return;
            }
            if (rules.contains(Rule.BLOCK_BATCHES) && name.equals("section_blocks_update")) {
                object.getAsJsonObject("blocks").asMap().forEach((pos, state) -> {
                    JsonObject block = new JsonObject();
                    block.add("pos", Describe.numbers(java.util.Arrays.stream(pos.split(" ")).mapToInt(Integer::parseInt).toArray()));
                    block.add("blockState", state);
                    emit(line, "block_update", block);
                });
                return;
            }
            if (rules.contains(Rule.PLAYER_BATCHES) && name.equals("player_info_update")) {
                object.getAsJsonArray("entries").forEach(entry -> {
                    JsonObject player = new JsonObject();
                    player.add("actions", object.get("actions"));
                    player.add("entry", entry);
                    emit(line, name, player);
                });
                return;
            }
        }
        emit(line, name, data);
    }

    /** Numbers must not depend on what happened before the reset. */
    private void startAnew() {
        teleports.clear();
        windows.clear();
        actions.clear();
        entities.values().removeIf(name -> !name.equals("self") && !name.startsWith(PLAYER));
        entityCounts.clear();
    }

    private void emit(Capture.Line line, String name, JsonElement data) {
        String dir = line.text("dir");
        String stream = rules.contains(Rule.STREAM_ORDER) ? stream(line.text("phase"), name, data) : "";
        out.accept(new Event(stream.isEmpty() ? "" : dir + " " + stream, dir, name, data, line.tick(), line.number(), wanted));
    }

    private Rule drop(String dir, String name, JsonObject data) {
        Rule rule = CLOCK.contains(name) || isLatency(name, data) ? Rule.KEEP_ALIVE
                : name.equals("set_time") ? Rule.TIME
                : name.equals("custom_payload") && data.has("tick") ? Rule.MARKERS
                : name.equals("custom_payload") && data.get("channel").getAsString().equals("brand") ? Rule.BRAND
                : BATCHES.contains(name) ? Rule.CHUNK_BATCHES
                : name.equals("bundle_delimiter") ? Rule.BUNDLES
                : name.equals("client_tick_end") || name.equals("player_loaded") || name.startsWith("move_player") && !moved(data) ? Rule.CLIENT_TIMING
                : null;
        return rule != null && rules.contains(rule) ? rule : null;
    }

    private static boolean isLatency(String name, JsonObject data) {
        return name.equals("player_info_update") && data.getAsJsonArray("actions").toString().equals("[\"update_latency\"]");
    }

    private boolean moved(JsonObject data) {
        boolean position = data.get("hasPos").getAsBoolean();
        boolean rotation = data.get("hasRot").getAsBoolean();
        boolean moved = false;
        for (String field : MOVE_FIELDS) {
            if (field.endsWith("Rot") ? rotation : position) {
                moved |= !data.get(field).equals(lastMove.put(field, data.get(field)));
            }
        }
        return moved;
    }

    private void rewrite(String name, JsonObject data) {
        if (rules.contains(Rule.BRAND) && name.equals("login_finished")) {
            data.remove("sessionId");
        }
        if (rules.contains(Rule.ADDRESS) && name.equals("intention")) {
            data.remove("hostName");
            data.remove("port");
        }
        if (name.equals("update_advancements")) {
            advancements(data);
        }
        if (rules.contains(Rule.HASH_ORDER) && name.equals("update_attributes")) {
            sort(data, "attributes", attribute -> attribute.get("attribute").getAsString());
        }
        if (rules.contains(Rule.RANDOM_SEEDS) && name.startsWith("sound")) {
            data.remove("seed");
        }
        if (rules.contains(Rule.RANDOM_PITCHES) && name.equals("sound") && hasRandomPitch(data)) {
            data.addProperty("pitch", "random");
        }
        if (rules.contains(Rule.KEEP_ALIVE) && name.equals("player_info_update")) {
            data.getAsJsonArray("entries").forEach(entry -> entry.getAsJsonObject().remove("latency"));
        }
        if (rules.contains(Rule.TELEPORT_IDS) && (name.equals("player_position") || name.equals("accept_teleportation"))) {
            data.add("id", ordinal(teleports, data.get("id").getAsInt()));
        }
        if (rules.contains(Rule.ACTION_IDS) && data.has("sequence")) {
            int number = data.get("sequence").getAsInt();
            data.add("sequence", number == 0 ? data.get("sequence") : ordinal(actions, number));
        }
        if (rules.contains(Rule.WINDOW_IDS) && data.has("containerId")) {
            int id = data.get("containerId").getAsInt();
            data.add("containerId", id <= 0 ? data.get("containerId") : ordinal(windows, id));
            data.remove("stateId");
        }
        if (rules.contains(Rule.ENTITY_IDS)) {
            nameEntities(name, data);
        }
    }

    private static boolean hasRandomPitch(JsonObject data) {
        String sound = data.get("sound").getAsString();
        float pitch = data.get("pitch").getAsFloat();
        if (sound.equals("block.piston.extend")) {
            return pitch >= 0.6F && pitch <= 0.85F;
        }
        if (sound.equals("block.piston.contract")) {
            return pitch >= 0.6F && pitch <= 0.75F;
        }
        return OPENING.matcher(sound).matches() && pitch >= 0.9F && pitch <= 1.0F;
    }

    private void advancements(JsonObject data) {
        if (rules.contains(Rule.REAL_TIME)) {
            data.getAsJsonObject("progress").asMap().values().forEach(progress ->
                    progress.getAsJsonObject().getAsJsonObject("criteria").asMap().values().forEach(criterion -> {
                        if (!criterion.getAsJsonObject().get("obtained").isJsonNull()) {
                            criterion.getAsJsonObject().addProperty("obtained", true);
                        }
                    }));
        }
        if (rules.contains(Rule.HASH_ORDER)) {
            sort(data, "added", each -> each.getAsJsonObject("advancement").get("id").getAsString());
        }
    }

    private static void sort(JsonObject data, String field, Function<JsonObject, String> name) {
        List<JsonElement> items = new ArrayList<>(data.getAsJsonArray(field).asList());
        items.sort(Comparator.comparing(item -> name.apply(item.getAsJsonObject())));
        JsonArray sorted = new JsonArray();
        items.forEach(sorted::add);
        data.add(field, sorted);
    }

    private static JsonPrimitive ordinal(Map<Integer, Integer> seen, int id) {
        return new JsonPrimitive("#" + seen.computeIfAbsent(id, key -> seen.size() + 1));
    }

    private void nameEntities(String name, JsonObject data) {
        if (name.equals("login")) {
            entities.clear();
            entityCounts.clear();
            entities.put(data.get("playerId").getAsInt(), "self");
        }
        if (name.equals("player_info_update")) {
            for (JsonElement entry : data.getAsJsonArray("entries")) {
                if (entry.getAsJsonObject().get("profile") instanceof JsonObject profile && !profile.get("name").getAsString().isEmpty()) {
                    playerNames.put(entry.getAsJsonObject().get("profileId").getAsString(), PLAYER + profile.get("name").getAsString());
                }
            }
        }
        if (name.equals("add_entity")) {
            String type = data.get("type").getAsString();
            String player = playerNames.get(data.get("uuid").getAsString());
            entities.put(data.get("id").getAsInt(), player != null ? player : type + "#" + entityCounts.merge(type, 1, Integer::sum));
            data.remove("uuid");
        }
        for (String field : List.copyOf(data.keySet())) {
            if (ENTITY_FIELDS.contains(field) || field.equals("id") && ENTITY_IN_ID.contains(name)) {
                data.add(field, entity(data.get(field)));
            }
        }
    }

    private JsonElement entity(JsonElement value) {
        if (value instanceof JsonArray ids) {
            JsonArray names = new JsonArray();
            ids.forEach(id -> names.add(entity(id)));
            return names;
        }
        if (!(value instanceof JsonPrimitive number) || !number.isNumber() || number.getAsInt() < 0) {
            return value;
        }
        return new JsonPrimitive(entities.computeIfAbsent(number.getAsInt(),
                id -> "unknown#" + entityCounts.merge("unknown", 1, Integer::sum)));
    }

    private static String stream(String phase, String name, JsonElement data) {
        if (!phase.equals("play")) {
            return phase;
        }
        if (!(data instanceof JsonObject object)) {
            return name;
        }
        for (String field : List.of("entityId", "id")) {
            if (field.equals("id") ? ENTITY_IN_ID.contains(name) : object.has(field)) {
                return "entity " + Text.brief(object.get(field));
            }
        }
        if (object.get("pos") instanceof JsonArray pos) {
            String place = String.join(" ", pos.asList().stream().map(JsonElement::getAsString).toList());
            return pos.size() == 3 ? "block " + place : (name.equals("light_update") ? "light " : "chunk ") + place;
        }
        return name;
    }
}
