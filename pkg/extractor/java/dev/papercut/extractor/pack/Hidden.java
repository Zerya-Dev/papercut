package dev.papercut.extractor.pack;

/** Reads what the game does not show to other classes. */
final class Hidden {
    private Hidden() {}

    @SuppressWarnings("unchecked")
    static <T> T field(Class<?> owner, String name, Object object) {
        try {
            var field = owner.getDeclaredField(name);
            field.setAccessible(true);
            return (T) field.get(object);
        } catch (ReflectiveOperationException error) {
            throw new IllegalStateException(owner + " has no field " + name + " any more", error);
        }
    }

    @SuppressWarnings("unchecked")
    static <T> T call(Class<?> owner, String name, Object object) {
        try {
            var method = owner.getDeclaredMethod(name);
            method.setAccessible(true);
            return (T) method.invoke(object);
        } catch (ReflectiveOperationException error) {
            throw new IllegalStateException(owner + " has no method " + name + " any more", error);
        }
    }
}
