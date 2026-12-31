package mpt.driver;

import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.StreamSupport;
import mpt.driver.mixin.CreeperAccessor;
import mpt.driver.mixin.EntityAccessor;
import mpt.driver.mixin.LegacyRandomSourceAccessor;
import mpt.driver.mixin.MobAccessor;
import mpt.driver.mixin.NearestTargetAccessor;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.util.RandomSource;
import net.minecraft.world.entity.AgeableMob;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.entity.ai.goal.WrappedGoal;
import net.minecraft.world.entity.ai.goal.target.NearestAttackableTargetGoal;
import net.minecraft.world.entity.animal.Animal;
import net.minecraft.world.entity.animal.golem.IronGolem;
import net.minecraft.world.entity.animal.turtle.Turtle;
import net.minecraft.world.entity.item.PrimedTnt;
import net.minecraft.world.entity.monster.Creeper;
import net.minecraft.world.entity.npc.villager.AbstractVillager;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.pathfinder.Path;
import net.minecraft.world.phys.Vec3;

/** Gives new entities a seed, and tells what is inside them. */
public final class Mobs {
    /** Other servers have these goals too, so they do not have the names of Mojang's classes. */
    private static final Map<String, String> GOALS = Map.ofEntries(
        Map.entry("WaterAvoidingRandomStrollGoal", "stroll"),
        Map.entry("RandomStrollGoal", "stroll"),
        Map.entry("RandomLookAroundGoal", "look_around"),
        Map.entry("EatBlockGoal", "eat"),
        Map.entry("ZombieAttackGoal", "attack"),
        Map.entry("MeleeAttackGoal", "attack"),
        Map.entry("AvoidEntityGoal", "avoid"),
        Map.entry("SpearUseGoal", "spear"),
        Map.entry("MoveThroughVillageGoal", "through_village"),
        Map.entry("ZombieAttackTurtleEggGoal", "trample_turtle_egg"));
    /** The goals that look for the nearest of a kind are one class. */
    private static final Map<Class<?>, String> SOUGHT = Map.of(
        Player.class, "player",
        AbstractVillager.class, "villager",
        IronGolem.class, "iron_golem",
        Turtle.class, "turtle");

    /** How many mobs were born since the first `spawn` with a seed, or -1 before it. */
    private static int births = -1;

    private Mobs() {}

    static List<Entity> in(ServerLevel level) {
        return StreamSupport.stream(level.getAllEntities().spliterator(), false)
            .filter(entity -> !(entity instanceof Player))
            .sorted(Comparator.comparingInt(Entity::getId))
            .toList();
    }

    /** The random numbers of a new mob. One that is born in a test with seeds gets the next number as its seed. */
    public static RandomSource randomOfNewMob() {
        return births >= 0 && Driver.isStepping() ? RandomSource.create(++births) : RandomSource.create();
    }

    static void forgetBirths() {
        births = -1;
    }

    static void seed(ServerLevel level, Set<Entity> before, long seed) {
        births = Math.max(births, 0);
        for (Entity entity : in(level)) {
            if (!before.contains(entity)) {
                ((EntityAccessor) entity).mpt$random().setSeed(seed);
            }
        }
    }

    static Object describe(ServerLevel level) {
        return Map.of("entities", in(level).stream().map(Mobs::describe).toList());
    }

    private static Map<String, Object> describe(Entity entity) {
        var described = new LinkedHashMap<String, Object>();
        described.put("id", entity.getId());
        described.put("type", BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toShortString());
        described.put("pos", numbers(entity.position()));
        described.put("velocity", numbers(entity.getDeltaMovement()));
        described.put("yaw", (double) entity.getYRot());
        described.put("pitch", (double) entity.getXRot());
        described.put("ground", entity.onGround());
        described.put("fall", entity.fallDistance);
        described.put("age", entity.tickCount);
        if (entity.getVehicle() != null) {
            described.put("vehicle", entity.getVehicle().getId());
        }
        if (entity instanceof LivingEntity living) {
            described.put("head", (double) living.yHeadRot);
            described.put("body", (double) living.yBodyRot);
            described.put("health", (double) living.getHealth());
            described.put("hurtTime", living.hurtTime);
            described.put("cooldown", living.damageCooldownTime);
            described.put("deathTime", living.deathTime);
            described.put("idle", living.getNoActionTime());
        }
        if (entity instanceof AgeableMob ageable) {
            described.put("growth", ageable.getAge());
        }
        if (entity instanceof Animal animal) {
            described.put("love", animal.getInLoveTime());
        }
        if (entity instanceof Mob mob) {
            described.put("goals", mob.getGoalSelector().getAvailableGoals().stream()
                .filter(WrappedGoal::isRunning).map(Mobs::nameOf).toList());
            described.put("path", describe(mob.getNavigation().getPath()));
            described.put("targets", ((MobAccessor) mob).mpt$targetSelector().getAvailableGoals().stream()
                .filter(WrappedGoal::isRunning).map(Mobs::nameOf).toList());
            described.put("target", mob.getTarget() == null ? 0 : mob.getTarget().getId());
            described.put("aggressive", mob.isAggressive());
        }
        if (entity instanceof Creeper) {
            described.put("swell", ((CreeperAccessor) entity).mpt$swell());
        }
        if (entity instanceof PrimedTnt tnt) {
            described.put("fuse", tnt.getFuse());
        }
        String random = state(((EntityAccessor) entity).mpt$random());
        if (random != null) {
            described.put("random", random);
        }
        return described;
    }

    /** The 48 bits of a source after its last draw, or null if it is of another sort. */
    static String state(RandomSource source) {
        return source instanceof LegacyRandomSourceAccessor random ? Long.toString(random.mpt$state().get()) : null;
    }

    private static Object describe(Path path) {
        if (path == null || path.isDone()) {
            return null;
        }
        List<int[]> nodes = new ArrayList<>();
        for (int index = 0; index < path.getNodeCount(); index++) {
            var node = path.getNode(index);
            nodes.add(new int[] {node.x, node.y, node.z});
        }
        return Map.of("nodes", nodes, "next", path.getNextNodeIndex());
    }

    private static String nameOf(WrappedGoal goal) {
        if (goal.getGoal() instanceof NearestAttackableTargetGoal<?> nearest) {
            Class<?> sought = ((NearestTargetAccessor) nearest).mpt$targetType();
            return SOUGHT.getOrDefault(sought, sought.getSimpleName().toLowerCase());
        }
        String name = goal.getGoal().getClass().getSimpleName();
        return GOALS.getOrDefault(name, name.replaceFirst("Goal$", "").replaceAll("(?<=[a-z])(?=[A-Z])", "_").toLowerCase());
    }

    private static double[] numbers(Vec3 of) {
        return new double[] {of.x, of.y, of.z};
    }
}
