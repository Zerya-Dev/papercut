import com.mojang.serialization.Lifecycle;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.client.core.registries.ClientRegistries;
import net.minecraft.client.model.geom.EntityModelSet;
import net.minecraft.client.renderer.entity.EntityRenderer;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.EntityRenderers;
import net.minecraft.core.MappedRegistry;

class Renderers {
    /** By the name of the entity. One that needs the graphics card already while it is made is left out. */
    static Map<String, EntityRenderer<?, ?>> all() {
        net.minecraft.SharedConstants.tryDetectVersion();
        net.minecraft.server.Bootstrap.bootStrap();
        var context = new EntityRendererProvider.Context(null, null, null, null, null, EntityModelSet.vanilla(), null, null, null, null, null);
        var providers = new MappedRegistry<EntityRendererProvider<?>>(ClientRegistries.ENTITY_RENDERER, Lifecycle.stable());
        EntityRenderers.bootstrap(providers);
        providers.freeze();
        Map<String, EntityRenderer<?, ?>> renderers = new TreeMap<>();
        for (var provider : providers.entrySet()) {
            try {
                renderers.put(provider.getKey().identifier().getPath(), provider.getValue().create(context));
            } catch (NullPointerException error) {
                System.err.println(provider.getKey() + " needs more than shapes: " + error);
            }
        }
        for (var avatar : EntityRenderers.createAvatarRenderers(context).entrySet()) {
            renderers.put("player_" + avatar.getKey().toString().toLowerCase(), avatar.getValue());
        }
        return renderers;
    }
}
