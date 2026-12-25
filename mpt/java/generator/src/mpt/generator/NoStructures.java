package mpt.generator;

import java.util.List;
import java.util.function.Predicate;
import net.minecraft.world.level.StructureManager;
import net.minecraft.world.level.levelgen.WorldOptions;
import net.minecraft.world.level.levelgen.structure.Structure;
import net.minecraft.world.level.levelgen.structure.StructureStart;

/** Vanilla asks this one for the structures that the ground has to fit. */
final class NoStructures extends StructureManager {
    NoStructures() {
        super(null, new WorldOptions(0, false, false), null);
    }

    @Override
    public List<StructureStart> startsForStructure(int x, int z, Predicate<Structure> wanted) {
        return List.of();
    }
}
