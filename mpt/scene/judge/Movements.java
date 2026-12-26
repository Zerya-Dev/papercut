import java.lang.reflect.Field;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import net.minecraft.client.model.Model;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.renderer.entity.EntityRenderer;

/** Every model that a renderer of an entity holds, moved for every moment that is given for its state. */
class Movements {
    /** By the class of the state, then by the name of the moment, the values of its fields. */
    private final Map<String, Map<String, Map<String, Object>>> moments;

    @SuppressWarnings("unchecked")
    Movements(Map<?, ?> moments) {
        this.moments = (Map<String, Map<String, Map<String, Object>>>) moments;
    }

    Map<String, Object> all() throws Exception {
        Map<String, Object> entities = new TreeMap<>();
        for (var renderer : Renderers.all().entrySet()) entities.put(renderer.getKey(), models(renderer.getValue()));
        return entities;
    }

    private Map<String, Object> models(EntityRenderer<?, ?> renderer) throws Exception {
        Map<String, Model<?>> found = new TreeMap<>();
        collect(renderer, "", found, Collections.newSetFromMap(new IdentityHashMap<>()));
        Object state = renderer.createRenderState();
        Map<String, Object> models = new TreeMap<>();
        for (var model : found.entrySet()) models.put(model.getKey(), move(model.getValue(), state.getClass()));
        return models;
    }

    private void collect(Object object, String path, Map<String, Model<?>> found, Set<Object> seen) throws Exception {
        if (object == null || !seen.add(object)) return;
        if (object instanceof Model<?> model) {
            found.put(path, model);
        } else if (object instanceof Map<?, ?> map) {
            for (var entry : map.entrySet()) collect(entry.getValue(), path + "/" + entry.getKey(), found, seen);
        } else if (object instanceof List<?> list) {
            for (int index = 0; index < list.size(); index++) collect(list.get(index), path + "/" + index, found, seen);
        } else if (!object.getClass().isHidden() && object.getClass().getName().matches("net\\.minecraft\\.client\\.(renderer\\.entity|model)\\..*")) {
            for (Field field : Fields.of(object.getClass())) {
                if (!field.getType().isPrimitive()) collect(field.get(object), path + "/" + field.getName(), found, seen);
            }
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> move(Model<?> model, Class<?> given) throws Exception {
        Class<?> wanted = null;
        for (Class<?> each = model.getClass(); wanted == null; each = each.getSuperclass()) {
            for (var method : each.getDeclaredMethods()) {
                if (method.getName().equals("setupAnim") && !method.isBridge()) wanted = method.getParameterTypes()[0];
            }
        }
        Class<?> type = wanted.isAssignableFrom(given) ? given : wanted;
        Map<String, Object> moved = new LinkedHashMap<>();
        for (var moment : moments.getOrDefault(type.getName().replace('.', '/'), Map.of()).entrySet()) {
            moved.put(moment.getKey(), States.attempt(() -> {
                Object state = States.at(type, moment.getValue());
                ((Model<Object>) model).setupAnim(state);
                return parts(model.root(), "", new TreeMap<>());
            }));
        }
        return Map.of("model", model.getClass().getName(), "state", type.getName(), "moments", moved);
    }

    private static Map<String, Object> parts(ModelPart part, String path, Map<String, Object> all) throws Exception {
        all.put(path + "/", List.of(Shapes.pose(part), part.visible, part.skipDraw));
        for (var child : Shapes.children(part).entrySet()) parts(child.getValue(), path + "/" + child.getKey(), all);
        return all;
    }
}
