package mpt.generator;

import com.mojang.datafixers.util.Pair;
import java.util.List;
import net.minecraft.core.Holder;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.BiomeSource;
import net.minecraft.world.level.biome.Climate;
import net.minecraft.world.level.biome.MultiNoiseBiomeSource;

/** Vanilla's search for the nearest biome starts from the last answer of the same thread, which decides between equals. */
final class BiomeSearch {
    private BiomeSearch() {}

    /** Makes the next answers independent of what this thread has searched before. */
    static void startAfresh(BiomeSource source) {
        if (source instanceof MultiNoiseBiomeSource noise) {
            ThreadLocal<?> last = Hidden.field(Hidden.field(parameters(noise), "index"), "lastResult");
            last.remove();
        }
    }

    static List<Pair<Climate.ParameterPoint, Holder<Biome>>> biomes(MultiNoiseBiomeSource source) {
        return parameters(source).values();
    }

    private static Climate.ParameterList<Holder<Biome>> parameters(MultiNoiseBiomeSource source) {
        return Hidden.call(source, "parameters", new Class<?>[0]);
    }
}
