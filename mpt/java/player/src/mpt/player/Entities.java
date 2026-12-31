package mpt.player;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.lang.reflect.Field;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.PositionAndRotation;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientboundAddEntityMotionPacket;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.network.protocol.game.ClientboundDamageEventPacket;
import net.minecraft.network.protocol.game.ClientboundEntityEventPacket;
import net.minecraft.network.protocol.game.ClientboundEntityPositionSyncPacket;
import net.minecraft.network.protocol.game.ClientboundMoveEntityPacket;
import net.minecraft.network.protocol.game.ClientboundMoveVehiclePacket;
import net.minecraft.network.protocol.game.ClientboundPlayerInfoUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundRemoveEntitiesPacket;
import net.minecraft.network.protocol.game.ClientboundRotateHeadPacket;
import net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket;
import net.minecraft.network.protocol.game.ClientboundSetEntityMotionPacket;
import net.minecraft.network.protocol.game.ClientboundSetEquipmentPacket;
import net.minecraft.network.protocol.game.ClientboundSetPassengersPacket;
import net.minecraft.network.protocol.game.ClientboundSwingAnimationPacket;
import net.minecraft.network.protocol.game.ClientboundTakeItemEntityPacket;
import net.minecraft.network.protocol.game.ClientboundTeleportEntityPacket;
import net.minecraft.network.protocol.game.VecDeltaCodec;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.PositionMoveRotation;
import net.minecraft.world.entity.PositionPath;
import net.minecraft.world.entity.PositionStep;
import net.minecraft.world.entity.Pose;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.phys.Vec3;

/** The entities around one player, by names that do not depend on the server. */
final class Entities {
    private static final String[] FLAGS =
        {"on_fire", "crouching", null, "sprinting", "swimming", "invisible", "glowing", "fall_flying"};

    private static final ClassValue<Field> HIDDEN_IDS = new ClassValue<>() {
        @Override
        protected Field computeValue(Class<?> type) {
            return idField(type);
        }
    };

    private static final class Known {
        final String name;
        final EntityType<?> type;
        final JsonObject state = new JsonObject();
        final VecDeltaCodec position = new VecDeltaCodec();
        float yaw;
        float pitch;
        float head;
        Boolean ground;
        Vec3 velocity = Vec3.ZERO;
        int flags;
        Pose pose = Pose.STANDING;
        final Map<String, ItemStack> items = new HashMap<>();
        String passengers = "[]";

        Known(String name, EntityType<?> type) {
            this.name = name;
            this.type = type;
        }
    }

    private final Consumer<JsonObject> probes;
    private final Faults faults;
    private final HolderLookup.Provider registries;
    private final Map<Integer, Known> known = new HashMap<>();
    /** Vanilla takes these away only after the `Respawn` that already made the client drop them. */
    private final Set<Integer> left = new HashSet<>();
    private final Map<UUID, String> players = new HashMap<>();
    private final Map<UUID, String> named = new HashMap<>();
    private final Map<String, Integer> counts = new HashMap<>();
    private int selfId;

    Entities(Consumer<JsonObject> probes, Faults faults, HolderLookup.Provider registries) {
        this.faults = faults;
        this.probes = probes;
        this.registries = registries;
    }

    void self(int id, String name) {
        selfId = id;
        known.put(id, new Known(name, EntityTypes.PLAYER));
    }

    /** A respawned player is a new entity, and nobody says what is as usual about it. */
    void selfAgain(int id) {
        Known self = known.get(id);
        self.flags = 0;
        self.pose = Pose.STANDING;
        List.of("air", "frost").forEach(self.state::remove);
    }

    /** After a reset only players are left, and counting starts again. */
    /** A client drops the entities of the world that it leaves, and keeps itself. */
    void forgetOthers() {
        for (int id : known.keySet()) {
            if (id != selfId) {
                left.add(id);
            }
        }
        known.keySet().removeIf(id -> id != selfId);
    }

    void startCountingAgain() {
        counts.clear();
    }

    Integer idOf(String name) {
        return known.entrySet().stream().filter(e -> e.getValue().name.equals(name)).map(Map.Entry::getKey).findFirst().orElse(null);
    }

    Vec3 positionOf(int id) {
        return known.get(id).position.getBase();
    }

    /** A waypoint names an entity by its id that lasts, also one that this player was never shown. */
    String nameOf(UUID id) {
        return players.getOrDefault(id, named.getOrDefault(id, "unknown"));
    }

    String nameOf(int id) {
        Known entity = known.get(id);
        return entity == null ? "unknown" : entity.name;
    }

    boolean handle(Packet<?> packet) {
        switch (packet) {
            case ClientboundPlayerInfoUpdatePacket p ->
                p.newEntries().forEach(entry -> players.put(entry.profileId(), entry.profile().name()));
            case ClientboundAddEntityPacket p -> appear(p);
            case ClientboundMoveEntityPacket p -> {
                Known entity = known.get(hiddenId(p));
                if (entity != null) {
                    PositionPath way = p.hasPosition() ? p.getPositionDelta().decode(entity.position) : null;
                    moved(entity, way, p.hasRotation() ? p.getYRot() : entity.yaw, p.hasRotation() ? p.getXRot() : entity.pitch, entity.head, p.isOnGround());
                }
            }
            case ClientboundRotateHeadPacket p -> {
                Known entity = known.get(hiddenId(p));
                if (entity != null && entity.head != p.getYHeadRot()) {
                    change(entity.name, "move").addProperty("head", rounded(entity.head = p.getYHeadRot()));
                }
            }
            case ClientboundEntityPositionSyncPacket p -> {
                Known entity = known.get(p.id());
                if (entity != null) {
                    moved(entity, p.position(), p.yRot(), p.xRot(), p.yHeadRot(), p.onGround());
                }
            }
            case ClientboundTeleportEntityPacket p -> {
                Known entity = known.get(p.id());
                if (entity != null) {
                    var before = new PositionMoveRotation(entity.position.getBase(), Vec3.ZERO, entity.yaw, entity.pitch);
                    var after = PositionMoveRotation.calculateAbsolute(before, p.change(), p.relatives());
                    moved(entity, PositionPath.of(after.position()), after.yRot(), after.xRot(), entity.head, p.onGround());
                }
            }
            case ClientboundSetEntityMotionPacket p -> {
                Known entity = known.get(p.id());
                if (entity != null && !place(p.movement()).equals(place(entity.velocity))) {
                    change(entity.name, "velocity").add("velocity", place(entity.velocity = p.movement()));
                }
            }
            case ClientboundSetEquipmentPacket p -> p.getSlots().forEach(slot ->
                equip(p.getEntity(), slot.getFirst().getSerializedName(), slot.getSecond()));
            case ClientboundSetEntityDataPacket p -> {
                Known entity = known.get(p.id());
                p.packedItems().forEach(value -> {
                    switch (value.value()) {
                        case ItemStack stack -> equip(p.id(), "item", stack);
                        case Pose pose when entity != null && entity.pose != pose -> {
                            entity.pose = pose;
                            change(p.id(), "pose").addProperty("pose", pose.getSerializedName());
                        }
                        case Byte flags when entity != null && value.id() == 0 && entity.flags != flags -> {
                            entity.flags = flags;
                            change(p.id(), "flags").add("flags", flags(flags));
                        }
                        default -> {}
                    }
                });
                if (entity != null) {
                    learn(entity, p);
                }
            }
            case ClientboundDamageEventPacket p -> {
                JsonObject hurt = change(p.entityId(), "hurt");
                if (p.sourceCauseId() >= 0) {
                    hurt.addProperty("by", nameOf(p.sourceCauseId()));
                }
                hurt.addProperty("damage", p.sourceType().unwrapKey().orElseThrow().identifier().toShortString());
            }
            case ClientboundEntityEventPacket p ->
                change(hiddenId(p), "event").addProperty("event", Names.entityEvent(p.getEventId()));
            case ClientboundSwingAnimationPacket p -> change(p.entityId(), "swing");
            case ClientboundAddEntityMotionPacket p -> change(nameOf(p.id()), "push").add("impulse", place(p.impulse()));
            case ClientboundSetPassengersPacket p -> ride(p);
            case ClientboundMoveVehiclePacket p -> putBack(p.movingTo());
            case ClientboundTakeItemEntityPacket p -> {
                JsonObject taken = change(p.itemId(), "taken");
                taken.addProperty("by", nameOf(p.playerId()));
                taken.addProperty("count", p.amount());
            }
            case ClientboundRemoveEntitiesPacket p -> p.entityIds().forEach(id -> {
                if (known.containsKey(id)) {
                    change(id, "disappear");
                    known.remove(id);
                } else if (!left.remove(id)) {
                    faults.add("entity " + id + " was taken away and never sent");
                }
            });
            default -> {
                return false;
            }
        }
        return true;
    }

    /** Only when they are others now. */
    private void ride(ClientboundSetPassengersPacket packet) {
        Known vehicle = known.get(packet.getVehicle());
        if (vehicle == null) {
            faults.add("passengers of entity " + packet.getVehicle() + " that was never sent");
            return;
        }
        var passengers = new JsonArray();
        for (int id : packet.getPassengers()) {
            passengers.add(nameOf(id));
        }
        if (!passengers.toString().equals(vehicle.passengers)) {
            vehicle.passengers = passengers.toString();
            change(vehicle.name, "passengers").add("passengers", passengers);
        }
    }

    /** The server put the vehicle that this player steers somewhere else than the player said. */
    private void putBack(PositionAndRotation to) {
        Known vehicle = known.values().stream()
            .filter(entity -> entity.passengers.contains("\"" + nameOf(selfId) + "\""))
            .findFirst()
            .orElse(null);
        JsonObject put = change(vehicle == null ? "unknown" : vehicle.name, "put-back");
        put.add("pos", place(to.position()));
        put.addProperty("yaw", rounded(to.yRot()));
        put.addProperty("pitch", rounded(to.xRot()));
    }

    private void appear(ClientboundAddEntityPacket p) {
        String type = BuiltInRegistries.ENTITY_TYPE.getKey(p.getType()).toShortString();
        String name = players.get(p.getUUID());
        if (name == null) {
            int number = counts.merge(type, 1, Integer::sum);
            name = number == 1 ? type : type + "#" + number;
        }
        named.put(p.getUUID(), name);
        var entity = new Known(name, p.getType());
        entity.position.setBase(new Vec3(p.getX(), p.getY(), p.getZ()));
        entity.yaw = p.getYRot();
        entity.pitch = p.getXRot();
        entity.head = p.getYHeadRot();
        if (known.put(p.getId(), entity) != null) {
            faults.add(name + " appeared twice");
        }
        JsonObject appeared = change(p.getId(), "appear");
        appeared.addProperty("type", type);
        appeared.add("pos", place(entity.position.getBase()));
        appeared.addProperty("yaw", rounded(entity.yaw));
        appeared.addProperty("pitch", rounded(entity.pitch));
        appeared.addProperty("head", rounded(entity.head));
        if (p.getType() == EntityTypes.FALLING_BLOCK) {
            appeared.addProperty("block", Chunks.describe(Block.stateById(p.getData())));
        }
        entity.velocity = p.getMovement();
        if (!place(entity.velocity).equals(place(Vec3.ZERO))) {
            appeared.add("velocity", place(entity.velocity));
        }
    }

    /** Health, age, variant, air, frost and points, when they are different now. */
    private void learn(Known entity, ClientboundSetEntityDataPacket packet) {
        var told = new JsonObject();
        packet.packedItems().forEach(value -> Details.read(entity.type, value, told));
        told.entrySet().removeIf(detail -> detail.getValue().equals(entity.state.get(detail.getKey())));
        // Every mob has its flags, so the arms are only news once they were up.
        if (!entity.state.has("aggressive") && told.has("aggressive") && !told.get("aggressive").getAsBoolean()) {
            told.remove("aggressive");
        }
        if (!told.isEmpty()) {
            JsonObject probe = change(entity.name, "state");
            told.entrySet().forEach(detail -> {
                entity.state.add(detail.getKey(), detail.getValue());
                probe.add(detail.getKey(), detail.getValue());
            });
        }
    }

    /** Only what is different now. Vanilla repeats positions from time to time. */
    private void moved(Known entity, PositionPath way, float yaw, float pitch, float head, boolean ground) {
        var move = new JsonObject();
        Vec3 to = way == null ? null : way.endPosition();
        if (to != null && !place(to).equals(place(entity.position.getBase()))) {
            move.add("pos", place(to));
            if (way instanceof PositionPath.Stepped steps && steps.steps().size() > 1) {
                move.add("steps", steps(steps));
            }
        }
        if (to != null) {
            entity.position.setBase(to);
        }
        if (yaw != entity.yaw) {
            move.addProperty("yaw", rounded(entity.yaw = yaw));
        }
        if (pitch != entity.pitch) {
            move.addProperty("pitch", rounded(entity.pitch = pitch));
        }
        if (head != entity.head) {
            move.addProperty("head", rounded(entity.head = head));
        }
        if (entity.ground == null || ground != entity.ground) {
            move.addProperty("ground", entity.ground = ground);
        }
        if (move.isEmpty()) {
            return;
        }
        JsonObject probe = change(entity.name, "move");
        move.entrySet().forEach(e -> probe.add(e.getKey(), e.getValue()));
    }

    private static JsonArray steps(PositionPath.Stepped way) {
        var steps = new JsonArray();
        for (PositionStep step : way.steps()) {
            var described = new JsonObject();
            described.addProperty("ticks", step.tickOffset());
            described.add("pos", place(step.position()));
            steps.add(described);
        }
        return steps;
    }

    private void equip(int id, String slot, ItemStack stack) {
        Known entity = known.get(id);
        if (entity == null || ItemStack.matches(stack, entity.items.getOrDefault(slot, ItemStack.EMPTY))) {
            return;
        }
        entity.items.put(slot, stack.copy());
        JsonObject equipped = change(id, "equip");
        equipped.addProperty("slot", slot);
        Items.describe(equipped, stack, registries);
    }

    private static JsonArray flags(int bits) {
        var names = new JsonArray();
        for (int i = 0; i < FLAGS.length; i++) {
            if ((bits >> i & 1) == 1 && FLAGS[i] != null) {
                names.add(FLAGS[i]);
            }
        }
        return names;
    }

    /** Some packets tell their entity only to a client's level, which this player does not have. */
    private static int hiddenId(Packet<?> packet) {
        try {
            return HIDDEN_IDS.get(packet.getClass()).getInt(packet);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Field idField(Class<?> type) {
        for (Class<?> declaring = type; declaring != null; declaring = declaring.getSuperclass()) {
            for (Field field : declaring.getDeclaredFields()) {
                if (field.getName().equals("entityId")) {
                    field.setAccessible(true);
                    return field;
                }
            }
        }
        throw new IllegalStateException(type + " has no entity id");
    }

    private JsonObject change(int id, String change) {
        return change(nameOf(id), change);
    }

    private JsonObject change(String name, String change) {
        var probe = new JsonObject();
        probe.addProperty("kind", "entity");
        probe.addProperty("entity", name);
        probe.addProperty("change", change);
        probes.accept(probe);
        return probe;
    }

    static JsonArray place(Vec3 at) {
        var place = new JsonArray();
        place.add(rounded(at.x));
        place.add(rounded(at.y));
        place.add(rounded(at.z));
        return place;
    }

    static double rounded(double value) {
        // Adding zero turns -0.0 into 0.0.
        return Math.round(value * 10_000) / 10_000.0 + 0.0;
    }
}
