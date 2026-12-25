package mpt.generator;

import sun.misc.Unsafe;

/** Reaches what the game does not show to other classes. */
final class Hidden {
    private Hidden() {}

    @SuppressWarnings("unchecked")
    static <T> T field(Object owner, String name) {
        return (T) read(owner.getClass(), name, owner);
    }

    /** For a field of a class above the one that the owner has. */
    @SuppressWarnings("unchecked")
    static <T> T field(Class<?> type, Object owner, String name) {
        return (T) read(type, name, owner);
    }

    @SuppressWarnings("unchecked")
    private static <T> T shared(Class<T> owner, String name) {
        return (T) read(owner, name, null);
    }

    static void set(Class<?> type, Object owner, String name, Object value) {
        try {
            var field = type.getDeclaredField(name);
            field.setAccessible(true);
            field.set(owner, value);
        } catch (ReflectiveOperationException error) {
            throw new IllegalStateException(type + " has no field " + name + " any more", error);
        }
    }

    private static Object read(Class<?> type, String name, Object owner) {
        try {
            var field = type.getDeclaredField(name);
            field.setAccessible(true);
            return field.get(owner);
        } catch (ReflectiveOperationException error) {
            throw new IllegalStateException(type + " has no field " + name + " any more", error);
        }
    }

    static <T> T withoutConstructor(Class<T> type) {
        try {
            Unsafe unsafe = shared(Unsafe.class, "theUnsafe");
            return type.cast(unsafe.allocateInstance(type));
        } catch (InstantiationException error) {
            throw new IllegalStateException(error);
        }
    }

    /** For a method without arguments that a class above the one of the owner declares. */
    @SuppressWarnings("unchecked")
    static <T> T call(Class<?> type, Object owner, String name) {
        try {
            var method = type.getDeclaredMethod(name);
            method.setAccessible(true);
            return (T) method.invoke(owner);
        } catch (ReflectiveOperationException error) {
            throw new IllegalStateException(type + " has no method " + name + " any more", error);
        }
    }

    @SuppressWarnings("unchecked")
    static <T> T call(Object owner, String name, Class<?>[] types, Object... arguments) {
        try {
            var method = owner.getClass().getDeclaredMethod(name, types);
            method.setAccessible(true);
            return (T) method.invoke(owner, arguments);
        } catch (ReflectiveOperationException error) {
            throw new IllegalStateException(owner.getClass() + ": cannot call " + name, error);
        }
    }
}
