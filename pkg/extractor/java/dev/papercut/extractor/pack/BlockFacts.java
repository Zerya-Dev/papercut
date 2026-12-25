package dev.papercut.extractor.pack;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import dev.papercut.extractor.PackKind;
import it.unimi.dsi.fastutil.objects.Object2IntMap;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.IntStream;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.Registry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.tags.BlockTags;
import net.minecraft.tags.FluidTags;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.level.EmptyBlockGetter;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.FireBlock;
import net.minecraft.world.level.block.state.BlockBehaviour;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.level.pathfinder.PathComputationType;
import net.minecraft.world.phys.shapes.CollisionContext;
import net.minecraft.world.phys.shapes.Shapes;

/** All other facts of a block. */
public final class BlockFacts implements PackKind {
    private static final BlockPos HERE = BlockPos.ZERO;
    private static final EmptyBlockGetter NOWHERE = EmptyBlockGetter.INSTANCE;

    private static final Object2IntMap<Block> CATCH_CHANCES = Hidden.field(FireBlock.class, "igniteOdds", Blocks.FIRE);
    private static final Object2IntMap<Block> BURN_CHANCES = Hidden.field(FireBlock.class, "burnOdds", Blocks.FIRE);

    private static final List<Fact> FACTS = List.of(
        Fact.flag("air", BlockState::isAir),
        Fact.text("fluid", BlockFacts::fluid, ""),
        Fact.number("fluid_level", state -> state.getFluidState().isEmpty() ? 8 : state.getFluidState().getAmount(), 8),
        Fact.flag("fluid_falling", state -> !state.getFluidState().isEmpty() && state.getFluidState().isFalling()),
        Fact.text("sound_set", state -> state.getSounds().map(key -> key.identifier().toString()).orElse(""), ""),
        Fact.number("map_color", state -> state.getMapColor(NOWHERE, HERE).id, 0),
        Fact.number("hardness", state -> state.getBlock().defaultDestroyTime(), 0),
        Fact.number("blast_resistance", state -> state.getBlock().getExplosionResistance(), 0),
        Fact.flag("needs_tool", BlockState::requiresCorrectToolForDrops),
        Fact.text("loot_table", BlockFacts::lootTable, state -> id(BuiltInRegistries.BLOCK, state.getBlock()).replace(":", ":blocks/")),
        Fact.text("block_entity", BlockFacts::blockEntity, ""),
        Fact.flag("burns_from_lava", BlockState::ignitedByLava),
        Fact.number("catch_chance", state -> CATCH_CHANCES.getInt(state.getBlock()), 0),
        Fact.number("burn_chance", state -> BURN_CHANCES.getInt(state.getBlock()), 0),
        Fact.number("friction", state -> state.getBlock().getFriction(), 0.6f),
        Fact.number("speed_factor", state -> state.getBlock().getSpeedFactor(), 1),
        Fact.number("jump_factor", state -> state.getBlock().getJumpFactor(), 1),
        Fact.number("bounce", state -> state.getBlock().getBounceRestitution(), 0),
        Fact.number("fall_factor", state -> 1 - state.getBlock().getFallDistanceReduction(), 1),
        Fact.text("push", state -> state.getPistonPushReaction().name().toLowerCase(Locale.ROOT), "push_pull"),
        Fact.text("instrument", state -> state.instrument().getSerializedName(), "harp"),
        new Fact("random_offset", BlockFacts::randomOffset, state -> new JsonArray()),
        Fact.flag("shape_needs_code", state -> state.getBlock().hasDynamicShape()),
        Fact.flag("random_ticks", BlockState::isRandomlyTicking),
        Fact.flag("comparator_reads", BlockState::hasAnalogOutputSignal),
        Fact.flag("gives_signal", BlockState::isSignalSource),
        Fact.number("light_emission", BlockState::getLightEmission, 0),
        Fact.flag("occludes", BlockState::canOcclude, state -> true),
        Fact.flag("skylight_passes", BlockState::propagatesSkylightDown),
        Fact.flag("light_uses_shape", BlockState::useShapeForLightOcclusion),
        Fact.number("light_dampening", BlockState::getLightDampening, BlockFacts::usualDampening),
        new Fact("closed_faces", BlockFacts::closedFaces, state -> new JsonArray()),
        Fact.flag("conductor", state -> state.isRedstoneConductor(NOWHERE, HERE), BlockFacts::isFullCube),
        Fact.flag("legacy_solid", BlockState::isSolid, BlockFacts::isFullCube),
        new Fact("spawnable", BlockFacts::spawnable, state -> new JsonPrimitive(
            state.isFaceSturdy(NOWHERE, HERE, Direction.UP) && state.getLightEmission() < 14)),
        Fact.flag("path_land", state -> state.isPathfindable(PathComputationType.LAND), state -> !isFullCube(state)),
        Fact.flag("path_water", state -> state.isPathfindable(PathComputationType.WATER),
            state -> state.getFluidState().is(FluidTags.WATER)),
        Fact.flag("path_air", state -> state.isPathfindable(PathComputationType.AIR), state -> !isFullCube(state)));

    private final BlockShapes shapes;

    public BlockFacts(BlockShapes shapes) {
        this.shapes = shapes;
    }

    @Override
    public Map<String, JsonObject> extract() {
        var output = new LinkedHashMap<String, JsonObject>();
        for (var block : BuiltInRegistries.BLOCK) {
            var states = block.getStateDefinition().getPossibleStates();
            states.forEach(BlockFacts::check);
            var file = new JsonObject();
            file.addProperty("id", BuiltInRegistries.BLOCK.getId(block));
            file.addProperty("first_state", Block.getId(states.getFirst()));
            if (states.size() > 1) {
                file.add("properties", properties(block));
                file.add("default_state", defaultState(block));
            }
            file.addProperty("shape", shapes.nameFor(block));
            Fact.addAll(file, block, FACTS);
            output.put("block/" + BuiltInRegistries.BLOCK.getKey(block).getPath(), file);
        }
        return output;
    }

    /** What the format leaves out because it always follows from other facts. */
    private static void check(BlockState state) {
        var collision = state.getCollisionShape(NOWHERE, HERE, CollisionContext.empty());
        var reachesOut = !collision.isEmpty() && Arrays.stream(Direction.Axis.values())
            .anyMatch(axis -> collision.min(axis) < 0 || collision.max(axis) > 1);
        must(state, "replaceable", state.canBeReplaced() == state.is(BlockTags.REPLACEABLE));
        must(state, "opaque", state.isSolidRender() == isOpaque(state));
        must(state, "large collision", state.getBlock().hasDynamicShape() || state.hasLargeCollisionShape() == reachesOut);
        for (var side : Direction.values()) {
            var support = state.getBlockSupportShape(NOWHERE, HERE);
            must(state, "sturdy", state.isFaceSturdy(NOWHERE, HERE, side) == Block.isFaceFull(support, side));
            var closed = isClosed(state, side);
            var covered = state.canOcclude() && state.useShapeForLightOcclusion()
                && Block.isFaceFull(state.getOcclusionShape(), side);
            must(state, "closed faces", closed == covered);
        }
    }

    private static void must(BlockState state, String rule, boolean holds) {
        if (!holds) {
            throw new IllegalStateException("the rule for \"" + rule + "\" in docs/data-packs.md is wrong for " + state);
        }
    }

    private static JsonObject properties(Block block) {
        var output = new JsonObject();
        for (var property : block.getStateDefinition().getProperties()) {
            var values = new JsonArray();
            names(property).forEach(values::add);
            output.add(property.getName(), values);
        }
        return output;
    }

    private static <T extends Comparable<T>> List<String> names(Property<T> property) {
        return property.getPossibleValues().stream().map(property::getName).toList();
    }

    private static JsonObject defaultState(Block block) {
        var output = new JsonObject();
        for (var property : block.getStateDefinition().getProperties()) {
            output.addProperty(property.getName(), valueName(block.defaultBlockState(), property));
        }
        return output;
    }

    private static <T extends Comparable<T>> String valueName(BlockState state, Property<T> property) {
        return property.getName(state.getValue(property));
    }

    private static String fluid(BlockState state) {
        return state.getFluidState().isEmpty() ? "" : id(BuiltInRegistries.FLUID, state.getFluidState().getType());
    }

    private static String lootTable(BlockState state) {
        return state.getBlock().getLootTable().map(key -> key.identifier().toString()).orElse("");
    }

    private static String blockEntity(BlockState state) {
        return BuiltInRegistries.BLOCK_ENTITY_TYPE.stream().filter(type -> type.isValid(state)).findFirst()
            .map(type -> id(BuiltInRegistries.BLOCK_ENTITY_TYPE, type)).orElse("");
    }

    /** The largest move to a side and down. */
    private static JsonElement randomOffset(BlockState state) {
        var output = new JsonArray();
        if (state.hasOffsetFunction()) {
            float sideways = Hidden.call(BlockBehaviour.class, "getMaxHorizontalOffset", state.getBlock());
            float down = Hidden.call(BlockBehaviour.class, "getMaxVerticalOffset", state.getBlock());
            var sinks = IntStream.range(0, 64).anyMatch(x -> state.getOffset(new BlockPos(x, 0, 0)).y != 0);
            output.add(sideways);
            output.add(sinks ? down : 0f);
        }
        return output;
    }

    private static int usualDampening(BlockState state) {
        return isOpaque(state) ? 15 : state.propagatesSkylightDown() ? 0 : 1;
    }

    private static JsonElement closedFaces(BlockState state) {
        return BlockShapes.sides(side -> isClosed(state, side));
    }

    /** Whether this side lets no light through although the block as a whole does. */
    private static boolean isClosed(BlockState state, Direction side) {
        return state.canOcclude() && state.useShapeForLightOcclusion()
            && Shapes.faceShapeOccludes(state.getFaceOcclusionShape(side), Shapes.empty());
    }

    /** True, false, or the entity types that may spawn here. */
    private static JsonElement spawnable(BlockState state) {
        var allowed = BuiltInRegistries.ENTITY_TYPE.stream()
            .filter(type -> state.isValidSpawn(NOWHERE, HERE, type)).toList();
        if (allowed.isEmpty() || allowed.size() == BuiltInRegistries.ENTITY_TYPE.size()) {
            return new JsonPrimitive(!allowed.isEmpty());
        }
        var names = new JsonArray();
        for (EntityType<?> type : allowed) {
            names.add(id(BuiltInRegistries.ENTITY_TYPE, type));
        }
        return names;
    }

    private static boolean isOpaque(BlockState state) {
        return state.canOcclude() && Block.isShapeFullBlock(state.getOcclusionShape());
    }

    private static boolean isFullCube(BlockState state) {
        return Block.isShapeFullBlock(state.getCollisionShape(NOWHERE, HERE, CollisionContext.empty()));
    }

    private static <T> String id(Registry<T> registry, T entry) {
        return registry.getKey(entry).toString();
    }
}
