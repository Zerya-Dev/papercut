package mpt.generator;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.core.Holder;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NumericTag;
import net.minecraft.nbt.StringTag;
import net.minecraft.nbt.Tag;
import net.minecraft.resources.Identifier;
import net.minecraft.util.ProblemReporter;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.entity.ai.attributes.Attribute;
import net.minecraft.world.entity.ai.attributes.Attributes;
import net.minecraft.world.entity.animal.equine.AbstractChestedHorse;
import net.minecraft.world.entity.animal.equine.Horse;
import net.minecraft.world.entity.monster.Shulker;
import net.minecraft.world.entity.monster.zombie.Zombie;
import net.minecraft.world.level.storage.TagValueOutput;

/** The line of an entity in the layers "mobs" and "structure-mobs", see "World generation" in docs/protocol.md. */
final class Entities {
    /** What the seed or a structure decides about one kind or another, never a mob's own source. */
    private static final String[] FIELDS = {
        "Color", "Facing", "HiddenGene", "Item", "LootTable", "LootTableSeed", "MainGene", "RabbitType", "Strength", "Type", "Variant",
        "VillagerData", "color", "equipment", "sound_variant", "variant"};
    private static final String[] FLAGS = {"HasLeftHorn", "HasRightHorn", "IsScreamingGoat"};
    private static final String[] OF_ZOMBIES = {"CanBreakDoors", "CanPickUpLoot", "IsBaby"};
    private static final Identifier BONUS = Identifier.withDefaultNamespace("random_spawn_bonus");

    private Entities() {}

    static String describe(Entity entity) {
        var line = new ArrayList<String>();
        line.add(BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString().replace("minecraft:", ""));
        line.add(decimal(entity.getX()));
        line.add(decimal(entity.getY()));
        line.add(decimal(entity.getZ()));
        // Vanilla turns the shulkers of end cities by chance, without a seed.
        line.add(entity instanceof Shulker ? "0.0" : decimal(entity.getYRot()));
        if (entity instanceof Mob mob) {
            var range = mob.getAttribute(Attributes.FOLLOW_RANGE);
            var bonus = range == null ? null : range.getModifier(BONUS);
            line.add(bonus == null ? "-" : decimal(bonus.amount()));
            line.add(mob.isLeftHanded() ? "left" : "right");
        }
        var saved = save(entity);
        if (saved.get("Age") instanceof NumericTag age) {
            line.add("age=" + age.intValue());
        }
        own(entity, saved).forEach((name, value) -> line.add(name + "=" + value));
        return String.join(" ", line);
    }

    private static Map<String, String> own(Entity entity, CompoundTag saved) {
        var own = new TreeMap<String, String>();
        for (var name : FIELDS) {
            put(own, name, saved.get(name), false);
        }
        if (entity instanceof Zombie) {
            for (var name : OF_ZOMBIES) {
                put(own, name, saved.get(name), true);
            }
        }
        for (var name : FLAGS) {
            put(own, name, saved.get(name), true);
        }
        if (saved.getBooleanOr("IsChickenJockey", false)) {
            own.put("IsChickenJockey", "true");
        }
        if (entity instanceof Horse horse) {
            base(own, horse, "jump_strength", Attributes.JUMP_STRENGTH);
            base(own, horse, "max_health", Attributes.MAX_HEALTH);
            base(own, horse, "movement_speed", Attributes.MOVEMENT_SPEED);
        } else if (entity instanceof AbstractChestedHorse horse) {
            base(own, horse, "max_health", Attributes.MAX_HEALTH);
        }
        return own;
    }

    private static void base(Map<String, String> own, Mob mob, String name, Holder<Attribute> attribute) {
        own.put(name, decimal(mob.getAttributeBaseValue(attribute)));
    }

    private static void put(Map<String, String> own, String name, Tag tag, boolean isFlag) {
        switch (tag) {
            case null -> {}
            case StringTag(var text) -> own.put(name, text.replace("minecraft:", ""));
            case NumericTag number when isFlag -> own.put(name, Boolean.toString(number.intValue() != 0));
            case NumericTag number -> own.put(name, number.box().toString());
            default -> own.put(name, tag.toString());
        }
    }

    private static CompoundTag save(Entity entity) {
        var output = TagValueOutput.createWithContext(ProblemReporter.DISCARDING, entity.registryAccess());
        entity.saveWithoutId(output);
        return output.buildResult();
    }

    /** Also without an exponent, which other languages write differently. */
    private static String decimal(float value) {
        return plain(Float.toString(value));
    }

    private static String decimal(double value) {
        return plain(Double.toString(value));
    }

    private static String plain(String text) {
        var plain = new BigDecimal(text).stripTrailingZeros().toPlainString();
        return plain.contains(".") ? plain : plain + ".0";
    }
}
