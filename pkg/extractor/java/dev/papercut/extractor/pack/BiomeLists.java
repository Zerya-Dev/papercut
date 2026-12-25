package dev.papercut.extractor.pack;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.mojang.serialization.JsonOps;
import dev.papercut.extractor.PackKind;
import java.util.LinkedHashMap;
import java.util.Map;
import net.minecraft.world.level.biome.Climate;
import net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterList;

/** Which climate each biome likes. Mojang's pack only names these lists. */
public final class BiomeLists implements PackKind {
    @Override
    public Map<String, JsonObject> extract() {
        var output = new LinkedHashMap<String, JsonObject>();
        MultiNoiseBiomeSourceParameterList.knownPresets().forEach((preset, list) -> {
            var biomes = new JsonArray();
            for (var entry : list.values()) {
                var biome = new JsonObject();
                biome.addProperty("biome", entry.getSecond().identifier().toString());
                biome.add("parameters",
                    Climate.ParameterPoint.CODEC.encodeStart(JsonOps.INSTANCE, entry.getFirst()).getOrThrow());
                biomes.add(biome);
            }
            var file = new JsonObject();
            file.add("biomes", biomes);
            output.put("biome_list/" + preset.id().getPath(), file);
        });
        return output;
    }
}
