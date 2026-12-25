package mpt.player;

import com.google.gson.JsonObject;
import java.util.stream.Collectors;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.component.DataComponentPatch;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtOps;
import net.minecraft.world.item.ItemStack;

/** Writes items the way the command `give` reads them. */
final class Items {
    static void describe(JsonObject into, ItemStack stack, HolderLookup.Provider registries) {
        if (!stack.isEmpty()) {
            into.addProperty("item", describe(stack, registries));
            into.addProperty("count", stack.getCount());
        }
    }

    static String nameOf(ItemStack stack) {
        return BuiltInRegistries.ITEM.getKey(stack.getItem()).toShortString();
    }

    private static String describe(ItemStack stack, HolderLookup.Provider registries) {
        String name = nameOf(stack);
        var ops = registries.createSerializationContext(NbtOps.INSTANCE);
        var patch = (CompoundTag) DataComponentPatch.CODEC.encodeStart(ops, stack.getComponentsPatch()).getOrThrow();
        String components = patch.keySet().stream()
            .sorted()
            .map(key -> key.startsWith("!") ? key : key + "=" + patch.get(key))
            .collect(Collectors.joining(","))
            .replace("minecraft:", "");
        return components.isEmpty() ? name : name + "[" + components + "]";
    }

    private Items() {}
}
