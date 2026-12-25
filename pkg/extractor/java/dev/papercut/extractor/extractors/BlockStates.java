package dev.papercut.extractor.extractors;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import dev.papercut.extractor.Extractor;
import java.util.function.Function;
import net.minecraft.core.Direction;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.shapes.Shapes;

/** One list per fact. The place in a list is the id of the block state. */
public final class BlockStates implements Extractor {
    @Override
    public String fileName() {
        return "block_states.json";
    }

    @Override
    public JsonElement extract() {
        var output = new JsonObject();
        output.add("air", list(state -> flag(state.isAir())));
        output.add("fluid", list(state -> flag(!state.getFluidState().isEmpty())));
        output.add("light_emission", list(state -> new JsonPrimitive(state.getLightEmission())));
        output.add("light_dampening", list(state -> new JsonPrimitive(state.getLightDampening())));
        output.add("closed_faces", list(state -> new JsonPrimitive(closedFaces(state))));
        output.add("sound_set", list(state -> new JsonPrimitive(soundSet(state))));
        return output;
    }

    private static JsonArray list(Function<BlockState, JsonPrimitive> fact) {
        var values = new JsonArray();
        for (var state : Block.BLOCK_STATE_REGISTRY) {
            values.add(fact.apply(state));
        }
        return values;
    }

    private static JsonPrimitive flag(boolean value) {
        return new JsonPrimitive(value ? 1 : 0);
    }

    /** One bit per direction for each face that lets no light through although the block itself does. */
    private static int closedFaces(BlockState state) {
        var closed = 0;
        if (state.canOcclude() && state.useShapeForLightOcclusion()) {
            for (var side : Direction.values()) {
                if (Shapes.faceShapeOccludes(state.getFaceOcclusionShape(side), Shapes.empty())) {
                    closed |= 1 << side.ordinal();
                }
            }
        }
        return closed;
    }

    /** Empty for a block without sounds. */
    private static String soundSet(BlockState state) {
        return state.getSounds().map(key -> key.identifier().toString()).orElse("");
    }
}
