package mpt.driver;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.util.ProblemReporter;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.Mob;
import net.minecraft.world.entity.MobCategory;
import net.minecraft.world.level.NaturalSpawner;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.storage.TagValueOutput;

/** The request `spawn_in_chunk`: vanilla's spawning for one chunk and category, from a seeded source. */
public final class Spawning {
    /** Where the runner has the origin of the tests. Its chunk is [0, 0], so chunks need no shift. */
    private static final BlockPos ORIGIN = new BlockPos(1, 64, 1);
    private static final int MOST_TIMES = 100_000;

    private static List<Entity> added;

    private Spawning() {}

    public static void added(Entity entity) {
        if (added != null) {
            added.add(entity);
        }
    }

    static Object inChunk(ServerLevel level, JsonObject params) throws RequestError {
        JsonArray at = params.getAsJsonArray("chunk");
        MobCategory category = category(params.get("category").getAsString());
        long seed = Driver.parseSeed(params);
        int times = params.get("times").getAsInt();
        boolean keep = params.get("keep").getAsBoolean();
        if (times < 1 || times > MOST_TIMES) {
            throw RequestError.invalid("times must be from 1 to " + MOST_TIMES);
        }
        LevelChunk chunk = level.getChunk(at.get(0).getAsInt(), at.get(1).getAsInt());

        var mobs = new ArrayList<Map<String, Object>>();
        level.getRandom().setSeed(seed);
        for (int time = 0; time < times; time++) {
            var born = new ArrayList<Entity>();
            added = born;
            try {
                NaturalSpawner.spawnCategoryForChunk(category, level, chunk, (type, l, pos, c) -> true, (mob, c) -> {});
            } finally {
                added = null;
            }
            int first = mobs.size();
            for (Entity entity : born) {
                Map<String, Object> described = describe(time, entity);
                if (entity.getVehicle() != null) {
                    int vehicle = born.indexOf(entity.getVehicle());
                    described.put("vehicle", vehicle < 0 ? -1 : first + vehicle);
                }
                mobs.add(described);
            }
            if (!keep) {
                born.forEach(Entity::discard);
            }
        }
        return Map.of("mobs", mobs, "random", Mobs.state(level.getRandom()));
    }

    private static MobCategory category(String name) throws RequestError {
        return Stream.of(MobCategory.values())
            .filter(category -> category != MobCategory.MISC && category.getSerializedName().equals(name))
            .findFirst()
            .orElseThrow(() -> RequestError.invalid("no category of mobs is called " + name));
    }

    private static Map<String, Object> describe(int time, Entity entity) {
        var described = new LinkedHashMap<String, Object>();
        described.put("time", time);
        described.put("kind", BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toShortString());
        described.put("pos", String.join(" ",
            text(entity.getX() - ORIGIN.getX()), text(entity.getY() - ORIGIN.getY()), text(entity.getZ() - ORIGIN.getZ())));
        described.put("yaw", (double) entity.getYRot());
        described.put("is_baby", entity instanceof Mob mob && mob.isBaby());
        if (entity instanceof Mob mob) {
            worn(described, mob);
        }
        return described;
    }

    private static void worn(Map<String, Object> described, Mob mob) {
        var output = TagValueOutput.createWithContext(ProblemReporter.DISCARDING, mob.registryAccess());
        mob.saveWithoutId(output);
        CompoundTag saved = output.buildResult();
        for (String name : List.of("equipment", "drop_chances")) {
            if (saved.get(name) instanceof CompoundTag tag) {
                described.put(name, tag.toString());
            }
        }
        described.put("can_pick_up_loot", mob.canPickUpLoot());
    }

    private static String text(double number) {
        return BigDecimal.valueOf(number).stripTrailingZeros().toPlainString();
    }
}
