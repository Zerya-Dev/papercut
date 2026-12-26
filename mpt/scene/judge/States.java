import java.lang.reflect.Field;
import java.util.Map;
import net.minecraft.world.entity.AnimationState;

/** What a renderer is told about an entity at one moment. */
class States {
    interface Attempt {
        Object run() throws Exception;
    }

    static Object attempt(Attempt attempt) {
        try {
            return attempt.run();
        } catch (Exception error) {
            return "failed: " + error;
        }
    }

    static Object at(Class<?> type, Map<String, Object> moment) throws Exception {
        Object state = type.isEnum() ? type.getEnumConstants()[0] : type.getDeclaredConstructor().newInstance();
        for (var field : moment.entrySet()) set(state, field.getKey(), field.getValue());
        return state;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static void set(Object state, String name, Object value) throws Exception {
        Field field = Fields.find(state.getClass(), name);
        Class<?> type = field.getType();
        if (type == AnimationState.class) ((AnimationState) field.get(state)).start(((Number) value).intValue());
        else if (type.isEnum()) field.set(state, Enum.valueOf((Class<Enum>) type, (String) value));
        else if (type == boolean.class) field.set(state, value);
        else if (type == float.class) field.setFloat(state, ((Number) value).floatValue());
        else if (type == double.class) field.setDouble(state, ((Number) value).doubleValue());
        else if (type == int.class) field.setInt(state, ((Number) value).intValue());
        else throw new IllegalArgumentException("no value for a " + type);
    }
}
