package mpt.player;

import java.lang.reflect.Modifier;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import net.minecraft.world.entity.EntityEvent;
import net.minecraft.world.level.block.LevelEvent;

/** The numbers of client effects, by the names of Mojang's constants. */
final class Names {
    private static final Map<Integer, String> ENTITY_EVENTS = constants(EntityEvent.class);
    private static final Map<Integer, String> LEVEL_EVENTS = constants(LevelEvent.class);

    static String entityEvent(int id) {
        return ENTITY_EVENTS.getOrDefault(id, "unknown_" + id);
    }

    static String levelEvent(int id) {
        return LEVEL_EVENTS.getOrDefault(id, "unknown_" + id);
    }

    private static Map<Integer, String> constants(Class<?> type) {
        Map<Integer, String> names = new HashMap<>();
        for (var field : type.getFields()) {
            if (Modifier.isStatic(field.getModifiers()) && (field.getType() == int.class || field.getType() == byte.class)) {
                try {
                    names.putIfAbsent(((Number) field.get(null)).intValue(), field.getName().toLowerCase(Locale.ROOT));
                } catch (IllegalAccessException e) {
                    throw new IllegalStateException(e);
                }
            }
        }
        return names;
    }

    private Names() {}
}
