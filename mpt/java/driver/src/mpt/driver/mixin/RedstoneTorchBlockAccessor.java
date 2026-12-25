package mpt.driver.mixin;

import java.util.List;
import java.util.Map;
import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.block.RedstoneTorchBlock;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

@Mixin(RedstoneTorchBlock.class)
public interface RedstoneTorchBlockAccessor {
    @Accessor("RECENT_TOGGLES")
    static Map<BlockGetter, List<RedstoneTorchBlock.Toggle>> mpt$recentToggles() {
        throw new AssertionError();
    }
}
