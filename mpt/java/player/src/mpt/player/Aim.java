package mpt.player;

import net.minecraft.core.BlockPos;
import net.minecraft.world.entity.PositionMoveRotation;
import net.minecraft.world.level.BlockGetter;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.entity.BlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.material.FluidState;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.phys.shapes.BooleanOp;
import net.minecraft.world.phys.shapes.CollisionContext;
import net.minecraft.world.phys.shapes.Shapes;

/** The block under the crosshair of a player. Entities and fluids do not stop the look. */
final class Aim {
    private static final double EDGE = 1.0E-7;

    private enum Pose {
        STANDING(1.8, 1.62),
        CROUCHING(1.5, 1.27),
        CRAWLING(0.6, 0.4);

        final double height;
        final double eyes;

        Pose(double height, double eyes) {
            this.height = height;
            this.eyes = eyes;
        }

        AABB around(Vec3 feet) {
            return AABB.ofSize(feet.add(0, height / 2, 0), 0.6, height, 0.6).deflate(EDGE);
        }
    }

    private Aim() {}

    static BlockHitResult at(Chunks chunks, PositionMoveRotation from, double reach) {
        Known known = new Known(chunks);
        Vec3 eye = from.position().add(0, eyeHeight(known, from.position()), 0);
        Vec3 end = eye.add(Vec3.directionFromRotation(from.xRot(), from.yRot()).scale(reach));
        return known.clip(
            new ClipContext(eye, end, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, CollisionContext.empty()));
    }

    /** Under a low ceiling the client crouches or crawls by itself. A player stuck in a block stays standing. */
    private static double eyeHeight(Known known, Vec3 feet) {
        for (Pose pose : Pose.values()) if (isFree(known, pose.around(feet))) return pose.eyes;
        return Pose.STANDING.eyes;
    }

    private static boolean isFree(Known known, AABB box) {
        for (BlockPos pos : BlockPos.betweenClosed(BlockPos.containing(box.getMinPosition()).below(), BlockPos.containing(box.getMaxPosition()))) {
            var shape = known.getBlockState(pos).getCollisionShape(known, pos).move(pos);
            if (Shapes.joinIsNotEmpty(shape, Shapes.create(box), BooleanOp.AND)) return false;
        }
        return true;
    }

    private record Known(Chunks chunks) implements BlockGetter {
        @Override
        public BlockEntity getBlockEntity(BlockPos pos) {
            return null;
        }

        @Override
        public BlockState getBlockState(BlockPos pos) {
            BlockState state = chunks.get(pos);
            return state == null ? Blocks.AIR.defaultBlockState() : state;
        }

        @Override
        public FluidState getFluidState(BlockPos pos) {
            return getBlockState(pos).getFluidState();
        }

        @Override
        public int getHeight() {
            return chunks.height();
        }

        @Override
        public int getMinY() {
            return chunks.minY();
        }
    }
}
