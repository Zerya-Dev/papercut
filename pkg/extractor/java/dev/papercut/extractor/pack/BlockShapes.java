package dev.papercut.extractor.pack;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import dev.papercut.extractor.PackKind;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.function.Predicate;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.EmptyBlockGetter;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.SupportType;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.shapes.CollisionContext;
import net.minecraft.world.phys.shapes.Shapes;
import net.minecraft.world.phys.shapes.VoxelShape;

/** Shapes in sixteenths of a block. Blocks with the same shapes share a file, which has the shortest of their names. */
public final class BlockShapes implements PackKind {
    private static final BlockPos HERE = BlockPos.ZERO;
    private static final BlockPos ELSEWHERE = new BlockPos(5, 0, 11);
    private static final JsonElement CUBE = boxes(Shapes.block());
    private static final JsonElement ALL_SIDES = sides(side -> true);

    private static final List<Fact> FACTS = List.of(
        new Fact("outline", BlockShapes::outline, state -> CUBE),
        new Fact("collision", BlockShapes::collision, BlockShapes::outline),
        new Fact("support", BlockShapes::support, BlockShapes::collision),
        new Fact("occlusion", BlockShapes::occlusion, BlockShapes::outline),
        new Fact("interaction", BlockShapes::interaction, state -> new JsonArray()),
        Fact.flag("follows_offset", state -> followsOffset(state, outlineAt(state))),
        new Fact("sturdy_full", state -> sturdy(state, SupportType.FULL), state -> ALL_SIDES),
        new Fact("sturdy_center", state -> sturdy(state, SupportType.CENTER), state -> sturdy(state, SupportType.FULL)),
        new Fact("sturdy_rigid", state -> sturdy(state, SupportType.RIGID), state -> sturdy(state, SupportType.FULL)));

    private final Map<JsonObject, String> names = new LinkedHashMap<>();
    private final Map<Block, JsonObject> files = new HashMap<>();

    public BlockShapes() {
        for (var block : BuiltInRegistries.BLOCK) {
            var file = new JsonObject();
            Fact.addAll(file, block, FACTS);
            files.put(block, file);
            var name = file.isEmpty() ? "cube" : BuiltInRegistries.BLOCK.getKey(block).getPath();
            names.merge(file, name, (one, other) -> other.length() < one.length() ? other : one);
        }
    }

    @Override
    public Map<String, JsonObject> extract() {
        var output = new LinkedHashMap<String, JsonObject>();
        names.forEach((file, name) -> output.put("block_shape/" + name, file));
        return output;
    }

    String nameFor(Block block) {
        return "minecraft:" + names.get(files.get(block));
    }

    private static JsonElement outline(BlockState state) {
        return still(state, outlineAt(state));
    }

    private static Function<BlockPos, VoxelShape> outlineAt(BlockState state) {
        return pos -> state.getShape(EmptyBlockGetter.INSTANCE, pos, CollisionContext.empty());
    }

    private static JsonElement collision(BlockState state) {
        return still(state, pos -> state.getCollisionShape(EmptyBlockGetter.INSTANCE, pos, CollisionContext.empty()));
    }

    private static JsonElement support(BlockState state) {
        return still(state, pos -> state.getBlockSupportShape(EmptyBlockGetter.INSTANCE, pos));
    }

    /** The game keeps this one for a fixed position, with the random offset of that position in it. */
    private static JsonElement occlusion(BlockState state) {
        var kept = boxes(state.getOcclusionShape());
        var outline = boxes(state.getShape(EmptyBlockGetter.INSTANCE, HERE, CollisionContext.empty()));
        return kept.equals(outline) ? outline(state) : kept;
    }

    private static JsonElement interaction(BlockState state) {
        return still(state, pos -> state.getInteractionShape(EmptyBlockGetter.INSTANCE, pos));
    }

    private static JsonElement sturdy(BlockState state, SupportType support) {
        return sides(side -> state.isFaceSturdy(EmptyBlockGetter.INSTANCE, HERE, side, support));
    }

    /** The shape without the random offset, where it follows that offset. */
    private static JsonElement still(BlockState state, Function<BlockPos, VoxelShape> shapeAt) {
        var here = shapeAt.apply(HERE);
        if (!followsOffset(state, shapeAt)) {
            return boxes(here);
        }
        var offset = state.getOffset(HERE);
        return boxes(here.move(-offset.x, -offset.y, -offset.z));
    }

    private static boolean followsOffset(BlockState state, Function<BlockPos, VoxelShape> shapeAt) {
        return state.hasOffsetFunction() && !boxes(shapeAt.apply(HERE)).equals(boxes(shapeAt.apply(ELSEWHERE)));
    }

    static JsonElement boxes(VoxelShape shape) {
        var boxes = new JsonArray();
        for (var box : shape.toAabbs()) {
            var numbers = new JsonArray();
            for (var number : new double[] {box.minX, box.minY, box.minZ, box.maxX, box.maxY, box.maxZ}) {
                numbers.add(sixteenths(number));
            }
            boxes.add(numbers);
        }
        return boxes;
    }

    /** Moving a shape back leaves errors in the last digits. */
    private static Number sixteenths(double number) {
        var rounded = Math.round(number * 16 * 1e9) / 1e9;
        return rounded == Math.rint(rounded) ? (Number) (long) rounded : (Number) rounded;
    }

    static JsonArray sides(Predicate<Direction> holds) {
        var names = new JsonArray();
        Arrays.stream(Direction.values()).filter(holds).forEach(side -> names.add(side.getSerializedName()));
        return names;
    }
}
