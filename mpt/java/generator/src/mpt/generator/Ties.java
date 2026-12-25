package mpt.generator;

import com.mojang.datafixers.util.Pair;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.core.Holder;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.Climate;
import net.minecraft.world.level.biome.MultiNoiseBiomeSource;
import net.minecraft.world.level.levelgen.densityfunction.SamplerContext;

/** Places where two biomes fit equally well. Vanilla then takes any of them, depending on what it searched before. */
final class Ties {
    private Ties() {}

    /** Block positions of the lowest corners of such cells, in this chunk and the ones around it. */
    static List<int[]> around(World world, ChunkPos pos) {
        var ties = new ArrayList<int[]>();
        if (!(world.biomeSource() instanceof MultiNoiseBiomeSource source)) {
            return ties;
        }
        var biomes = BiomeSearch.biomes(source);
        var climate = world.random.createClimateSampler(SamplerContext.EMPTY_UNCACHED);
        var column = new Column(biomes);
        for (var x = pos.x() * 4 - 4; x < pos.x() * 4 + 8; x++) {
            for (var z = pos.z() * 4 - 4; z < pos.z() * 4 + 8; z++) {
                for (var y = world.minY() >> 2; y < world.minY() + world.height() >> 2; y++) {
                    if (column.isTie(climate.sample(x, y, z))) {
                        ties.add(new int[] {x * 4, y * 4, z * 4});
                    }
                }
            }
        }
        return ties;
    }

    /** In most worlds only the depth changes from cell to cell upwards, so the rest of the distance is kept. */
    private static final class Column {
        private final List<Pair<Climate.ParameterPoint, Holder<Biome>>> biomes;
        private final long[] rest;
        private Climate.TargetPoint last;

        Column(List<Pair<Climate.ParameterPoint, Holder<Biome>>> biomes) {
            this.biomes = biomes;
            rest = new long[biomes.size()];
        }

        boolean isTie(Climate.TargetPoint target) {
            if (last == null || !target.equals(new Climate.TargetPoint(last.temperature(), last.humidity(),
                    last.continentalness(), last.erosion(), target.depth(), last.weirdness()))) {
                for (var index = 0; index < rest.length; index++) {
                    rest[index] = distanceWithoutDepth(biomes.get(index).getFirst(), target);
                }
                last = target;
            }
            var best = Long.MAX_VALUE;
            Holder<Biome> biome = null;
            var tie = false;
            for (var index = 0; index < rest.length; index++) {
                if (rest[index] > best) {
                    continue;
                }
                var candidate = biomes.get(index);
                var distance = rest[index] + square(candidate.getFirst().depth().distance(target.depth()));
                if (distance < best) {
                    best = distance;
                    biome = candidate.getSecond();
                    tie = false;
                } else if (distance == best && !candidate.getSecond().equals(biome)) {
                    tie = true;
                }
            }
            return tie;
        }
    }

    private static long distanceWithoutDepth(Climate.ParameterPoint point, Climate.TargetPoint target) {
        return square(point.temperature().distance(target.temperature()))
            + square(point.humidity().distance(target.humidity()))
            + square(point.continentalness().distance(target.continentalness()))
            + square(point.erosion().distance(target.erosion()))
            + square(point.weirdness().distance(target.weirdness()))
            + square(point.offset());
    }

    private static long square(long value) {
        return value * value;
    }
}
