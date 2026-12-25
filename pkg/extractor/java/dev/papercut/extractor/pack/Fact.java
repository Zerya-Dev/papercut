package dev.papercut.extractor.pack;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import java.util.List;
import java.util.function.Function;
import java.util.function.Predicate;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;

/** A fact and the value that the format gives it when a file leaves it out, see docs/data-packs.md. */
record Fact(String name, Function<BlockState, JsonElement> value, Function<BlockState, JsonElement> usual) {
    static Fact flag(String name, Predicate<BlockState> value, Predicate<BlockState> usual) {
        return new Fact(name, state -> new JsonPrimitive(value.test(state)), state -> new JsonPrimitive(usual.test(state)));
    }

    static Fact flag(String name, Predicate<BlockState> value) {
        return flag(name, value, state -> false);
    }

    static Fact number(String name, Function<BlockState, Number> value, Function<BlockState, Number> usual) {
        return new Fact(name, state -> new JsonPrimitive(value.apply(state)), state -> new JsonPrimitive(usual.apply(state)));
    }

    static Fact number(String name, Function<BlockState, Number> value, Number usual) {
        return number(name, value, state -> usual);
    }

    static Fact text(String name, Function<BlockState, String> value, Function<BlockState, String> usual) {
        return new Fact(name, state -> new JsonPrimitive(value.apply(state)), state -> new JsonPrimitive(usual.apply(state)));
    }

    static Fact text(String name, Function<BlockState, String> value, String usual) {
        return text(name, value, state -> usual);
    }

    static void addAll(JsonObject file, Block block, List<Fact> facts) {
        for (var fact : facts) {
            var states = block.getStateDefinition().getPossibleStates();
            if (!states.stream().allMatch(state -> fact.value.apply(state).equals(fact.usual.apply(state)))) {
                file.add(fact.name, Variants.of(block, fact.value));
            }
        }
    }
}
