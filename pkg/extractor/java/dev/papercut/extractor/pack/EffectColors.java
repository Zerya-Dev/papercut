package dev.papercut.extractor.pack;

import com.google.gson.JsonObject;
import dev.papercut.extractor.PackKind;
import java.util.Map;
import net.minecraft.core.registries.BuiltInRegistries;

/** The colors of the particles around somebody with an effect. */
public final class EffectColors implements PackKind {
    @Override
    public Map<String, JsonObject> extract() {
        var colors = new JsonObject();
        for (var effect : BuiltInRegistries.MOB_EFFECT) {
            colors.addProperty(BuiltInRegistries.MOB_EFFECT.getKey(effect).toString(), effect.getColor());
        }
        return Map.of("effect/colors", colors);
    }
}
