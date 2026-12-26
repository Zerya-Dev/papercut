import com.mojang.blaze3d.vertex.PoseStack;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.client.model.Model;
import net.minecraft.client.renderer.SubmitNodeCollector;
import net.minecraft.client.renderer.entity.EntityRenderer;
import net.minecraft.client.renderer.entity.state.EntityRenderState;
import net.minecraft.client.renderer.rendertype.RenderType;
import net.minecraft.client.renderer.state.level.CameraRenderState;
import org.joml.Matrix4f;

/** What the renderer of each entity gives to the graphics card: models, textures, tints and places. */
class Drawings {
    private final Map<String, Map<String, Map<String, Object>>> moments;

    @SuppressWarnings("unchecked")
    Drawings(Map<?, ?> moments) {
        this.moments = (Map<String, Map<String, Map<String, Object>>>) moments;
    }

    Map<String, Object> all() {
        Map<String, Object> entities = new TreeMap<>();
        for (var renderer : Renderers.all().entrySet()) entities.put(renderer.getKey(), drawings(renderer.getValue()));
        return entities;
    }

    private Map<String, Object> drawings(EntityRenderer<?, ?> renderer) {
        Class<?> type = renderer.createRenderState().getClass();
        Map<String, Object> drawings = new LinkedHashMap<>();
        for (var moment : moments.getOrDefault(type.getName().replace('.', '/'), Map.of()).entrySet()) {
            drawings.put(moment.getKey(), States.attempt(() -> drawing(renderer, States.at(type, moment.getValue()))));
        }
        return drawings;
    }

    @SuppressWarnings("unchecked")
    private static List<Object> drawing(EntityRenderer<?, ?> renderer, Object state) {
        List<Object> drawn = new ArrayList<>();
        var collector = (SubmitNodeCollector) Proxy.newProxyInstance(Drawings.class.getClassLoader(), new Class<?>[] {SubmitNodeCollector.class}, (self, method, given) -> {
            if (method.getName().equals("order")) return self;
            if (method.isDefault()) return java.lang.reflect.InvocationHandler.invokeDefault(self, method, given);
            if (method.getName().equals("submitModel")) drawn.add(model(given));
            return null;
        });
        ((EntityRenderer<?, EntityRenderState>) renderer).submit((EntityRenderState) state, new PoseStack(), collector, new CameraRenderState());
        return drawn;
    }

    private static Map<String, Object> model(Object[] given) throws Exception {
        Matrix4f place = ((PoseStack) given[2]).last().pose();
        List<Object> matrix = new ArrayList<>();
        for (float number : place.get(new float[16])) matrix.add(number);
        return Map.of("model", ((Model<?>) given[0]).getClass().getName(), "texture", texture((RenderType) given[3]), "tint", given[6], "matrix", matrix);
    }

    private static String texture(RenderType type) throws Exception {
        var textures = (Map<?, ?>) Fields.read(Fields.read(type, "state"), "textures");
        Object first = textures.get("Sampler0");
        return first == null ? "" : Fields.read(first, "location").toString();
    }
}
