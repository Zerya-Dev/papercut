package mpt.generator;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import net.minecraft.core.registries.Registries;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.biome.FeatureSorter;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.ChunkGenerator;
import net.minecraft.world.level.levelgen.structure.Structure;

/** What each feature changes, to find the first one that is wrong. */
final class Changes implements Decoration.Observer {
    /** It has a feature or a structure. */
    record Change(int[] chunk, int step, int index, String feature, String structure, int changed, String blocks) {}

    private record Place(int step, int index) {}

    private record NewBlock(int x, int y, int z, BlockState state) {}

    /** Most sections are this one, so they need no comparison. */
    private static final BlockState[] EMPTY = new BlockState[4096];
    private static final Comparator<NewBlock> ORDER =
        Comparator.comparingInt(NewBlock::x).thenComparingInt(NewBlock::z).thenComparingInt(NewBlock::y);

    static {
        Arrays.fill(EMPTY, Blocks.AIR.defaultBlockState());
    }

    private final World world;
    private final Decoration decoration;
    private final Map<String, List<Place>> places = new HashMap<>();
    private final Map<ChunkPos, BlockState[][]> known = new HashMap<>();
    private final List<Change> changes = new ArrayList<>();
    private ChunkPos last;
    private Place place;

    Changes(World world, Decoration decoration) {
        this.world = world;
        this.decoration = decoration;
        var names = world.game.registries().lookupOrThrow(Registries.PLACED_FEATURE);
        Supplier<List<FeatureSorter.StepFeatureData>> steps = Hidden.field(ChunkGenerator.class, world.generator, "featuresPerStep");
        for (var step = 0; step < steps.get().size(); step++) {
            var features = steps.get().get(step).features();
            for (var index = 0; index < features.size(); index++) {
                places.computeIfAbsent(String.valueOf(names.getKey(features.get(index))), name -> new ArrayList<>())
                    .add(new Place(step, index));
            }
        }
        for (var pos : Decoration.around(decoration.middle, 2)) {
            var sections = new BlockState[world.height() / 16][];
            Arrays.setAll(sections, section -> read(pos, section));
            known.put(pos, sections);
        }
    }

    List<Change> all() {
        decoration.run(this);
        return changes;
    }

    @Override
    public void placed(ChunkPos chunk, String feature) {
        if (!chunk.equals(last)) {
            last = chunk;
            place = new Place(0, -1);
        }
        // A feature can be in the lists of several steps.
        place = places.get(feature).stream()
            .filter(next -> next.step > place.step || next.step == place.step && next.index > place.index)
            .findFirst().orElseThrow();
        add(chunk, place, feature, null);
    }

    @Override
    public void placed(ChunkPos chunk, Structure structure) {
        add(chunk, new Place(structure.step().ordinal(), world.structures.indexOf(structure)), null, world.structures.name(structure));
    }

    private void add(ChunkPos chunk, Place place, String feature, String structure) {
        var blocks = new ArrayList<NewBlock>();
        for (var pos : Decoration.around(chunk, 1)) {
            compare(pos, blocks);
        }
        blocks.sort(ORDER);
        var hash = new Hash();
        for (var block : blocks) {
            hash.add(block.x, 4).add(block.y, 4).add(block.z, 4).add(Hash.of(ChunkLayers.name(block.state)), 8);
        }
        changes.add(new Change(new int[] {chunk.x(), chunk.z()}, place.step, place.index, feature, structure, blocks.size(), hash.toString()));
    }

    private void compare(ChunkPos pos, List<NewBlock> blocks) {
        var sections = known.get(pos);
        for (var section = 0; section < sections.length; section++) {
            var now = read(pos, section);
            var before = sections[section];
            for (var at = 0; now != before && at < now.length; at++) {
                if (now[at] != before[at]) {
                    blocks.add(new NewBlock(pos.getBlockX(at >> 8), world.minY() + section * 16 + (at & 15),
                        pos.getBlockZ(at >> 4 & 15), now[at]));
                }
            }
            sections[section] = now;
        }
    }

    private BlockState[] read(ChunkPos pos, int index) {
        var section = decoration.chunk(pos).getSection(index);
        if (!section.maybeHas(state -> state != EMPTY[0])) {
            return EMPTY;
        }
        var states = new BlockState[EMPTY.length];
        Arrays.setAll(states, at -> section.getBlockState(at >> 8, at & 15, at >> 4 & 15));
        return states;
    }
}
