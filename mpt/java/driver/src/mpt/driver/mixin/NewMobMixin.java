package mpt.driver.mixin;

import mpt.driver.Mobs;
import net.minecraft.util.RandomSource;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.entity.projectile.Projectile;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/** A seed has to be there before the first draw, and the constructor draws the UUID. */
@Mixin(Entity.class)
public abstract class NewMobMixin {
    @Redirect(method = "<init>", at = @At(value = "INVOKE", target = "Lnet/minecraft/util/RandomSource;create()Lnet/minecraft/util/RandomSource;"))
    private RandomSource mpt$seededRandom() {
        return (Object) this instanceof Mob || (Object) this instanceof Projectile ? Mobs.randomOfNewMob() : RandomSource.create();
    }
}
