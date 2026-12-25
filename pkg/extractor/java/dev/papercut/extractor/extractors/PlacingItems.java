package dev.papercut.extractor.extractors;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import dev.papercut.extractor.Extractor;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.item.BlockItem;

/** The block that each item places, for items that place one. */
public final class PlacingItems implements Extractor {
    @Override
    public String fileName() {
        return "placing_items.json";
    }

    @Override
    public JsonElement extract() {
        var output = new JsonObject();
        for (var item : BuiltInRegistries.ITEM) {
            if (item instanceof BlockItem placing) {
                var block = BuiltInRegistries.BLOCK.getKey(placing.getBlock());
                output.addProperty(BuiltInRegistries.ITEM.getKey(item).toString(), block.toString());
            }
        }
        return output;
    }
}
