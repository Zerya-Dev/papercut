package mpt.player;

import com.google.gson.JsonObject;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.util.HashMap;
import java.util.Map;
import net.minecraft.core.Holder;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.ExperienceOrb;
import net.minecraft.world.entity.LivingEntity;

/** Reads health, age, variant, air, frost and the points of an orb out of the numbered values that a server sends about an entity. */
final class Details {
    private static final Map<EntityType<?>, Class<?>> CLASSES = classes();
    private static final int HEALTH = idOf(LivingEntity.class, "DATA_HEALTH_ID");
    private static final int POINTS = idOf(ExperienceOrb.class, "DATA_VALUE");
    private static final int AIR = idOf(Entity.class, "DATA_AIR_SUPPLY_ID");
    private static final int FROST = idOf(Entity.class, "DATA_TICKS_FROZEN");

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
            case Boolean baby when value.id() == idOf(entity, "DATA_BABY_ID") -> state.addProperty("baby", baby);
            case Holder<?> variant -> variant.unwrapKey()
                .filter(key -> key.registry().getPath().endsWith("_variant") && !key.registry().getPath().contains("sound"))
                .ifPresent(key -> state.addProperty("variant", key.identifier().toShortString()));
            default -> {}
        }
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
