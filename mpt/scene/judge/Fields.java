import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.List;

class Fields {
    static Object read(Object object, String name) throws Exception {
        return find(object.getClass(), name).get(object);
    }

    static Field find(Class<?> type, String name) throws Exception {
        for (Field field : of(type).reversed()) if (field.getName().equals(name)) return field;
        throw new NoSuchFieldException(type.getName() + "." + name);
    }

    /** The fields of an object, with those of its parents first. */
    static List<Field> of(Class<?> type) {
        if (type == null || type.getName().startsWith("java.")) return new ArrayList<>();
        List<Field> fields = of(type.getSuperclass());
        for (Field field : type.getDeclaredFields()) {
            if (Modifier.isStatic(field.getModifiers())) continue;
            field.setAccessible(true);
            fields.add(field);
        }
        return fields;
    }
}
