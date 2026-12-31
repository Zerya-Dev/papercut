package mpt.player;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;
import net.minecraft.advancements.Advancement;
import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.core.HolderLookup;
import io.netty.buffer.Unpooled;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientboundBlockDestructionPacket;
import net.minecraft.network.protocol.game.ClientboundExplodePacket;
import net.minecraft.network.protocol.game.ClientboundGameEventPacket;
import net.minecraft.network.protocol.game.ClientboundLevelEventPacket;
import net.minecraft.network.protocol.game.ClientboundLevelParticlesPacket;
import net.minecraft.network.protocol.game.ClientboundPlayerAbilitiesPacket;
import net.minecraft.network.protocol.game.ClientboundSelectAdvancementsTabPacket;
import net.minecraft.network.protocol.game.ClientboundUpdateAdvancementsPacket;
import net.minecraft.network.protocol.game.ServerboundSeenAdvancementsPacket;
import net.minecraft.resources.Identifier;
import net.minecraft.network.protocol.game.ClientboundSetExperiencePacket;
import net.minecraft.network.protocol.game.ClientboundSetHealthPacket;
import net.minecraft.network.protocol.game.ClientboundSoundEntityPacket;
import net.minecraft.network.protocol.game.ClientboundSoundPacket;
import net.minecraft.network.protocol.game.ClientboundTrackedWaypointPacket;
import net.minecraft.world.entity.PositionMoveRotation;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.LevelEvent;
import net.minecraft.world.phys.Vec3;

/** Everything a player sees besides blocks and messages, see "Probes" in mpt/docs/protocol.md. */
final class Probes {
    private static final Set<Integer> HOLD_A_BLOCK = Set.of(LevelEvent.PARTICLES_AND_SOUND_DESTROY_BLOCK,
        LevelEvent.PARTICLES_DESTROY_BLOCK, LevelEvent.PARTICLES_AND_SOUND_BRUSH_BLOCK_COMPLETE);

    private static final double SAME_PLACE = 0.01;

    private static final int CRACK_STAGES = 10;
    private static final List<String> WAYPOINT_CHANGES = List.of("add", "remove", "update");

    final Entities entities;
    final Inventory inventory;
    final Recipes recipes;
    private final Consumer<JsonObject> probes;
    private float health = Float.NaN;
    private int food;
    private float bar = Float.NaN;
    private int level;
    private int points;
    private GameType mode;
    private Vec3 leftFrom;
    private Vec3 wanted;

    Probes(Consumer<JsonObject> probes, Faults faults, HolderLookup.Provider registries) {
        this.probes = probes;
        this.entities = new Entities(probes, faults, registries);
        this.inventory = new Inventory(probes, registries);
        this.recipes = new Recipes(probes, registries);
    }

    void tickEnded(long number) {
        wanted = null;
        if (number == 0) {
            entities.startCountingAgain();
            inventory.startCountingAgain();
        }
    }

    void changedDimension(String dimension, List<String> packets) {
        JsonObject probe = add("dimension");
        probe.addProperty("dimension", dimension);
        var sent = new JsonArray();
        packets.forEach(sent::add);
        probe.add("packets", sent);
    }

    void moving(Vec3 from, Vec3 to) {
        leftFrom = from;
        wanted = to;
    }

    /** The server moved the player: by a teleport, or back to where it was because it refused a move. */
    void moved(String self, PositionMoveRotation to) {
        Vec3 at = to.position();
        if (wanted != null && at.closerThan(leftFrom, SAME_PLACE) && !at.closerThan(wanted, SAME_PLACE)) {
            JsonObject refused = add("refused");
            refused.add("to", Entities.place(wanted));
            refused.add("pos", Entities.place(at));
            return;
        }
        JsonObject move = add("entity");
        move.addProperty("entity", self);
        move.addProperty("change", "move");
        move.add("pos", Entities.place(at));
        move.addProperty("yaw", Entities.rounded(to.yRot()));
        move.addProperty("pitch", Entities.rounded(to.xRot()));
    }

    void gameMode(GameType now) {
        if (now != mode) {
            mode = now;
            add("gamemode").addProperty("mode", now.getName());
        }
    }

    Packet<?> advancementTab(String tab) {
        return new ServerboundSeenAdvancementsPacket(ServerboundSeenAdvancementsPacket.Action.OPENED_TAB, Identifier.parse(tab));
    }

    private void advancements(ClientboundUpdateAdvancementsPacket packet) {
        JsonObject probe = add("advancements");
        probe.addProperty("reset", packet.shouldReset());
        probe.addProperty("toast", packet.showAdvancements());
        var added = new JsonArray();
        packet.added().stream().sorted(Comparator.comparing(a -> a.advancement().id().toString()))
            .forEach(a -> added.add(advancement(a)));
        probe.add("added", added);
        probe.add("removed", strings(packet.removed().stream().map(Identifier::toString)));
        var progress = new JsonObject();
        packet.progress().entrySet().stream().sorted(Comparator.comparing(e -> e.getKey().toString())).forEach(e -> {
            var criteria = new JsonObject();
            criteria.add("done", strings(StreamSupport.stream(e.getValue().getCompletedCriteria().spliterator(), false)));
            criteria.add("left", strings(StreamSupport.stream(e.getValue().getRemainingCriteria().spliterator(), false)));
            progress.add(e.getKey().toString(), criteria);
        });
        probe.add("progress", progress);
    }

    private static JsonArray strings(Stream<String> names) {
        var array = new JsonArray();
        names.sorted().forEach(array::add);
        return array;
    }

    private static JsonObject advancement(ClientboundUpdateAdvancementsPacket.PositionedAdvancement positioned) {
        Advancement value = positioned.advancement().value();
        var told = new JsonObject();
        told.addProperty("id", positioned.advancement().id().toString());
        value.parent().ifPresent(parent -> told.addProperty("parent", parent.toString()));
        value.display().ifPresent(display -> {
            var shown = new JsonObject();
            shown.addProperty("title", key(display.title()));
            shown.addProperty("description", key(display.description()));
            shown.addProperty("icon", display.icon().item().getRegisteredName());
            shown.addProperty("frame", display.type().getSerializedName());
            var flags = new JsonArray();
            if (display.background().isPresent()) {
                flags.add("background");
            }
            if (display.showToast()) {
                flags.add("toast");
            }
            if (display.hidden()) {
                flags.add("hidden");
            }
            shown.add("flags", flags);
            display.background().ifPresent(asset -> shown.addProperty("background", asset.id().toString()));
            shown.addProperty("x", positioned.x());
            told.add("display", shown);
        });
        var requirements = new JsonArray();
        value.requirements().requirements().forEach(any -> {
            var names = new JsonArray();
            any.forEach(names::add);
            requirements.add(names);
        });
        told.add("requirements", requirements);
        told.addProperty("telemetry", value.sendsTelemetryEvent());
        return told;
    }

    /** The packet keeps its fields to itself, so it is read as the bytes that a client gets. */
    private void waypoint(ClientboundTrackedWaypointPacket packet) {
        var bytes = new FriendlyByteBuf(Unpooled.buffer());
        packet.waypoint().write(bytes);
        JsonObject probe = add("waypoint");
        probe.addProperty("change", WAYPOINT_CHANGES.get(((Enum<?>) (Object) packet.operation()).ordinal()));
        probe.addProperty("entity", bytes.readBoolean() ? entities.nameOf(bytes.readUUID()) : bytes.readUtf());
        String style = bytes.readIdentifier().toString();
        if (!style.equals("minecraft:default")) {
            probe.addProperty("style", style);
        }
        if (bytes.readBoolean()) {
            probe.addProperty("color", "#%02x%02x%02x".formatted(bytes.readUnsignedByte(), bytes.readUnsignedByte(), bytes.readUnsignedByte()));
        }
        switch (bytes.readVarInt()) {
            case 1 -> probe.add("pos", Entities.place(new Vec3(bytes.readVarInt(), bytes.readVarInt(), bytes.readVarInt())));
            case 2 -> {
                var chunk = new JsonArray();
                chunk.add(bytes.readVarInt());
                chunk.add(bytes.readVarInt());
                probe.add("chunk", chunk);
            }
            case 3 -> probe.addProperty("angle", bytes.readFloat());
            default -> {}
        }
        bytes.release();
    }

    private static String key(Component text) {
        return text.getContents() instanceof TranslatableContents translatable ? translatable.getKey() : text.getString();
    }

    private static String particleName(ParticleOptions particle) {
        return BuiltInRegistries.PARTICLE_TYPE.getKey(particle.getType()).toShortString();
    }

    void handle(Packet<?> packet) {
        if (entities.handle(packet) || inventory.handle(packet) || recipes.handle(packet)) {
            return;
        }
        switch (packet) {
            case ClientboundSoundPacket p -> sound(p.getSound().value().location().toShortString(), p.getSource().getName(),
                p.getVolume(), p.getPitch()).add("pos", Entities.place(new Vec3(p.getX(), p.getY(), p.getZ())));
            case ClientboundSoundEntityPacket p -> sound(p.getSound().value().location().toShortString(), p.getSource().getName(),
                p.getVolume(), p.getPitch()).addProperty("entity", entities.nameOf(p.getId()));
            case ClientboundLevelEventPacket p -> {
                JsonObject effect = add("effect");
                effect.addProperty("effect", Names.levelEvent(p.getType()));
                effect.add("pos", Entities.place(Vec3.atLowerCornerOf(p.getPos())));
                if (HOLD_A_BLOCK.contains(p.getType())) {
                    effect.addProperty("data", Chunks.describe(Block.stateById(p.getData())));
                } else {
                    effect.addProperty("data", p.getData());
                }
            }
            case ClientboundBlockDestructionPacket p -> {
                JsonObject cracks = add("cracks");
                cracks.addProperty("entity", entities.nameOf(p.getId()));
                var pos = new JsonArray();
                List.of(p.getPos().getX(), p.getPos().getY(), p.getPos().getZ()).forEach(pos::add);
                cracks.add("pos", pos);
                if (p.getProgress() < CRACK_STAGES) {
                    cracks.addProperty("stage", p.getProgress());
                }
            }
            case ClientboundExplodePacket p -> {
                JsonObject effect = add("effect");
                effect.addProperty("effect", "explosion");
                effect.add("pos", Entities.place(p.center()));
                effect.addProperty("power", p.radius());
                effect.addProperty("cells", p.blockCount());
                p.explosionParticle().ifPresent(particle -> effect.addProperty("particle", particleName(particle)));
                p.explosionSound().ifPresent(sound -> effect.addProperty("sound", sound.value().location().toShortString()));
                var blockParticles = new JsonArray();
                p.blockParticles().unwrap().forEach(entry -> blockParticles.add("%s %s %s %d".formatted(
                    particleName(entry.value().particle()), entry.value().scaling(), entry.value().speed(), entry.weight())));
                effect.add("blockParticles", blockParticles);
            }
            case ClientboundLevelParticlesPacket p -> {
                JsonObject particles = add("particles");
                particles.addProperty("particle", BuiltInRegistries.PARTICLE_TYPE.getKey(p.particle().getType()).toShortString());
                particles.add("pos", Entities.place(new Vec3(p.x(), p.y(), p.z())));
                particles.addProperty("count", p.count());
                particles.add("spread", Entities.place(new Vec3(p.xDist(), p.yDist(), p.zDist())));
                particles.add("speed", Entities.place(new Vec3(p.xMaxSpeed(), p.yMaxSpeed(), p.zMaxSpeed())));
            }
            case ClientboundUpdateAdvancementsPacket p -> advancements(p);
            case ClientboundTrackedWaypointPacket p -> waypoint(p);
            case ClientboundSelectAdvancementsTabPacket p -> {
                Identifier tab = p.getTab();
                add("advancement-tab").addProperty("tab", tab == null ? null : tab.toString());
            }
            case ClientboundPlayerAbilitiesPacket p -> {
                JsonObject abilities = add("abilities");
                abilities.addProperty("invulnerable", p.isInvulnerable());
                abilities.addProperty("flying", p.isFlying());
                abilities.addProperty("mayfly", p.canFly());
                abilities.addProperty("instabuild", p.canInstabuild());
            }
            case ClientboundSetHealthPacket p -> {
                if (p.getHealth() != health || p.getFood() != food) {
                    JsonObject probe = add("health");
                    probe.addProperty("health", Entities.rounded(health = p.getHealth()));
                    probe.addProperty("food", food = p.getFood());
                }
            }
            case ClientboundSetExperiencePacket p -> {
                if (p.getExperienceProgress() != bar || p.getExperienceLevel() != level || p.getTotalExperience() != points) {
                    JsonObject probe = add("experience");
                    probe.addProperty("bar", Entities.rounded(bar = p.getExperienceProgress()));
                    probe.addProperty("level", level = p.getExperienceLevel());
                    probe.addProperty("points", points = p.getTotalExperience());
                }
            }
            case ClientboundGameEventPacket p when p.getEvent() == ClientboundGameEventPacket.CHANGE_GAME_MODE ->
                gameMode(GameType.byId(Math.round(p.getParam())));
            case ClientboundGameEventPacket p when p.getEvent() == ClientboundGameEventPacket.WIN_GAME -> add("credits");
            default -> {}
        }
    }

    private JsonObject sound(String name, String source, float volume, float pitch) {
        JsonObject sound = add("sound");
        sound.addProperty("sound", name);
        sound.addProperty("source", source);
        sound.addProperty("volume", Entities.rounded(volume));
        sound.addProperty("pitch", Entities.rounded(pitch));
        return sound;
    }

    private JsonObject add(String kind) {
        var probe = new JsonObject();
        probe.addProperty("kind", kind);
        probes.accept(probe);
        return probe;
    }
}
