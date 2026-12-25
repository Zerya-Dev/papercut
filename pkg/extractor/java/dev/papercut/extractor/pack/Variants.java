package dev.papercut.extractor.pack;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;

/** A fact of a block: one value, or an object with a value for each combination of the properties that matter. */
final class Variants {
    private Variants() {}

    static JsonElement of(Block block, Function<BlockState, JsonElement> fact) {
        var values = block.getStateDefinition().getPossibleStates().stream()
            .collect(Collectors.toMap(Function.identity(), fact));
        List<Property<?>> needed = new ArrayList<>(block.getStateDefinition().getProperties());
        for (var property : List.copyOf(needed)) {
            var others = needed.stream().filter(other -> other != property).toList();
            if (byName(block, others, values) != null) {
                needed.remove(property);
            }
        }
        return needed.isEmpty() ? values.get(block.defaultBlockState()) : byName(block, needed, values);
    }

    /** Null if these properties do not tell all values apart. */
    private static JsonObject byName(
            Block block, Collection<Property<?>> properties, Map<BlockState, JsonElement> values) {
        var variants = new JsonObject();
        for (var state : block.getStateDefinition().getPossibleStates()) {
            var name = properties.stream().map(property -> name(state, property)).collect(Collectors.joining(","));
            var value = values.get(state);
            if (!variants.has(name)) {
                variants.add(name, value);
            } else if (!variants.get(name).equals(value)) {
                return null;
            }
        }
        return variants;
    }

    private static <T extends Comparable<T>> String name(BlockState state, Property<T> property) {
        return property.getName() + "=" + property.getName(state.getValue(property));
    }
}
