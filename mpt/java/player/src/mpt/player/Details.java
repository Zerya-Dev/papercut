package mpt.player;

import com.google.gson.JsonObject;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.IntFunction;
import net.minecraft.core.Holder;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.util.StringRepresentable;
import net.minecraft.world.entity.vehicle.boat.AbstractBoat;
import net.minecraft.world.entity.item.PrimedTnt;
import net.minecraft.world.entity.monster.Creeper;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.ExperienceOrb;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.TamableAnimal;
import net.minecraft.world.entity.animal.axolotl.Axolotl;
import net.minecraft.world.entity.animal.cow.MushroomCow;
import net.minecraft.world.entity.animal.equine.Horse;
import net.minecraft.world.entity.animal.equine.Llama;
import net.minecraft.world.entity.animal.equine.Markings;
import net.minecraft.world.entity.animal.equine.TraderLlama;
import net.minecraft.world.entity.animal.equine.Variant;
import net.minecraft.world.entity.animal.fish.Salmon;
import net.minecraft.world.entity.animal.fox.Fox;
import net.minecraft.world.entity.animal.parrot.Parrot;
import net.minecraft.world.entity.animal.rabbit.Rabbit;
import net.minecraft.world.entity.npc.villager.VillagerData;
import net.minecraft.world.item.DyeColor;

/** Reads health, air, frost and what decides the look of an entity out of the numbered values that a server sends about it. */
final class Details {
    private static final Map<EntityType<?>, Class<?>> CLASSES = classes();
    private static final int HEALTH = idOf(LivingEntity.class, "DATA_HEALTH_ID");
    private static final int POINTS = idOf(ExperienceOrb.class, "DATA_VALUE");
    private static final int AIR = idOf(Entity.class, "DATA_AIR_SUPPLY_ID");
    private static final int FROST = idOf(Entity.class, "DATA_TICKS_FROZEN");
    private static final int SHEARED = 1 << 4;
    private static final int SITTING = 1;
    private static final int AGGRESSIVE = 4;

    private record Numbered(String field, IntFunction<? extends StringRepresentable> variant) {}

    /** Kinds of mobs whose variants have numbers and not names. */
    private static final Map<Class<?>, Numbered> NUMBERED = Map.of(
        Axolotl.class, new Numbered("DATA_VARIANT", Axolotl.Variant::byId),
        Fox.class, new Numbered("DATA_TYPE_ID", Fox.Variant::byId),
        Horse.class, new Numbered("DATA_ID_TYPE_VARIANT", id -> Variant.byId(id & 0xFF)),
        Llama.class, new Numbered("DATA_VARIANT_ID", Llama.Variant::byId),
        MushroomCow.class, new Numbered("DATA_TYPE", id -> MushroomCow.Variant.values()[id]),
        Parrot.class, new Numbered("DATA_VARIANT_ID", Parrot.Variant::byId),
        Rabbit.class, new Numbered("DATA_TYPE_ID", Rabbit.Variant::byId),
        Salmon.class, new Numbered("DATA_TYPE", Salmon.Variant::byId),
        TraderLlama.class, new Numbered("DATA_VARIANT_ID", Llama.Variant::byId));

    private Details() {}

    /** Adds what this value says to `state`, or nothing. */
    static void read(EntityType<?> type, SynchedEntityData.DataValue<?> value, JsonObject state) {
        Class<?> entity = CLASSES.getOrDefault(type, Object.class);
        switch (value.value()) {
            case Float health when value.id() == HEALTH && LivingEntity.class.isAssignableFrom(entity) ->
                state.addProperty("health", Entities.rounded(health));
            case Integer points when value.id() == POINTS && entity == ExperienceOrb.class -> state.addProperty("points", points);
            case Integer air when value.id() == AIR -> state.addProperty("air", air);
            case Integer frost when value.id() == FROST -> state.addProperty("frost", frost);
            case Integer fuse when entity == PrimedTnt.class && value.id() == idOf(entity, "DATA_FUSE_ID") -> state.addProperty("fuse", fuse);
            case Integer swelling when entity == Creeper.class && value.id() == idOf(entity, "DATA_SWELL_DIR") ->
                state.addProperty("swelling", swelling);
            case Boolean charged when entity == Creeper.class && value.id() == idOf(entity, "DATA_IS_POWERED") ->
                state.addProperty("charged", charged);
            case Boolean lit when entity == Creeper.class && value.id() == idOf(entity, "DATA_IS_IGNITED") ->
                state.addProperty("lit", lit);
            case Boolean rowing when AbstractBoat.class.isAssignableFrom(entity) && value.id() == idOf(AbstractBoat.class, "DATA_ID_PADDLE_LEFT") ->
                state.addProperty("left_paddle", rowing);
            case Boolean rowing when AbstractBoat.class.isAssignableFrom(entity) && value.id() == idOf(AbstractBoat.class, "DATA_ID_PADDLE_RIGHT") ->
                state.addProperty("right_paddle", rowing);
            case Integer boost when value.id() == idOf(entity, "DATA_BOOST_TIME") -> state.addProperty("boost", boost);
            case Boolean baby when value.id() == idOf(entity, "DATA_BABY_ID") -> state.addProperty("baby", baby);
            case Integer size when value.id() == idOf(entity, "ID_SIZE") -> state.addProperty("size", size);
            case Integer number when NUMBERED.get(entity) instanceof Numbered of && value.id() == idOf(entity, of.field) -> {
                state.addProperty("variant", of.variant.apply(number).getSerializedName());
                if (entity == Horse.class) state.addProperty("markings", Markings.byId(number >> 8 & 0xFF).name().toLowerCase(Locale.ROOT));
            }
            case Byte flags when value.id() == idOf(entity, "DATA_MOB_FLAGS_ID") ->
                state.addProperty("aggressive", (flags & AGGRESSIVE) != 0);
            case Byte wool when value.id() == idOf(entity, "DATA_WOOL_ID") -> {
                state.addProperty("variant", DyeColor.byId(wool & 0xF).getSerializedName());
                state.addProperty("sheared", (wool & SHEARED) != 0);
            }
            case Byte flags when TamableAnimal.class.isAssignableFrom(entity) && value.id() == idOf(TamableAnimal.class, "DATA_FLAGS_ID") ->
                state.addProperty("sitting", (flags & SITTING) != 0);
            case VillagerData villager -> {
                state.addProperty("variant", shortName(villager.type()));
                state.addProperty("profession", shortName(villager.profession()));
                state.addProperty("level", villager.level());
            }
            case Holder<?> variant -> variant.unwrapKey()
                .filter(key -> key.registry().getPath().endsWith("_variant") && !key.registry().getPath().contains("sound"))
                .ifPresent(key -> state.addProperty("variant", key.identifier().toShortString()));
            default -> {}
        }
    }

    private static String shortName(Holder<?> holder) {
        return holder.unwrapKey().orElseThrow().identifier().toShortString();
    }

    /** The number of a value is only known to the class of the entity, or to one above it. */
    private static int idOf(Class<?> entity, String name) {
        for (Class<?> declaring = entity; declaring != null; declaring = declaring.getSuperclass()) {
            for (Field field : declaring.getDeclaredFields()) {
                if (field.getName().equals(name)) {
                    try {
                        field.setAccessible(true);
                        return ((EntityDataAccessor<?>) field.get(null)).id();
                    } catch (IllegalAccessException e) {
                        throw new IllegalStateException(e);
                    }
                }
            }
        }
        return -1;
    }

    private static Map<EntityType<?>, Class<?>> classes() {
        var classes = new HashMap<EntityType<?>, Class<?>>();
        for (Field field : EntityTypes.class.getFields()) {
            if (Modifier.isStatic(field.getModifiers()) && field.getGenericType() instanceof ParameterizedType of
                && of.getActualTypeArguments()[0] instanceof Class<?> entity) {
                try {
                    if (field.get(null) instanceof EntityType<?> type) classes.put(type, entity);
                } catch (IllegalAccessException e) {
                    throw new IllegalStateException(e);
                }
            }
        }
        return classes;
    }
}
