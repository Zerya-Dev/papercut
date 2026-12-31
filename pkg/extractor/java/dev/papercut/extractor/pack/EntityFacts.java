package dev.papercut.extractor.pack;

import com.google.gson.JsonObject;
import dev.papercut.extractor.PackKind;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.entity.EntityDimensions;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.SpawnPlacementType;
import net.minecraft.world.entity.SpawnPlacementTypes;
import net.minecraft.world.entity.SpawnPlacements;
import net.minecraft.world.entity.ai.attributes.DefaultAttributes;
import net.minecraft.world.item.SpawnEggItem;

/** What all mobs of a kind share. The player is left out. */
public final class EntityFacts implements PackKind {
    /** Camels also have one for sitting. */
    private static final List<String> YOUNG_FIELDS = List.of("BABY_DIMENSIONS", "BABY_STANDING_DIMENSIONS");

    private static final Map<?, ?> PLACED = Hidden.field(SpawnPlacements.class, "DATA_BY_TYPE", null);

    @Override
    public Map<String, JsonObject> extract() {
        var classes = classes();
        var output = new LinkedHashMap<String, JsonObject>();
        for (var type : BuiltInRegistries.ENTITY_TYPE) {
            var kind = classes.get(type);
            if (type != EntityTypes.PLAYER && kind != null && LivingEntity.class.isAssignableFrom(kind)) {
                var name = BuiltInRegistries.ENTITY_TYPE.getKey(type).getPath();
                output.put("entity/" + name, facts(name, living(type), kind));
            }
        }
        return output;
    }

    private static JsonObject facts(String name, EntityType<? extends LivingEntity> type, Class<?> kind) {
        var file = new JsonObject();
        file.addProperty("entity", name);
        file.addProperty("category", type.getCategory().getName());
        addSize(file, type.getDimensions());
        young(kind).ifPresent(dimensions -> {
            var young = new JsonObject();
            addSize(young, dimensions);
            file.add("young", young);
        });
        file.addProperty("tracking_range", type.clientTrackingRange());
        file.addProperty("update_interval", type.updateInterval());
        var attributes = attributes(type);
        if (!attributes.isEmpty()) {
            file.add("attributes", attributes);
        }
        if (type.fireImmune()) {
            file.addProperty("fire_immune", true);
        }
        if (PLACED.containsKey(type)) {
            var placement = new JsonObject();
            placement.addProperty("type", placementName(SpawnPlacements.getPlacementType(type)));
            placement.addProperty("heightmap", SpawnPlacements.getHeightmapType(type).getSerializedName());
            file.add("spawn_placement", placement);
        }
        SpawnEggItem.byId(type).ifPresent(egg ->
            file.addProperty("spawn_egg", BuiltInRegistries.ITEM.getKey(egg.value()).toString()));
        return file;
    }

    private static void addSize(JsonObject object, EntityDimensions dimensions) {
        object.addProperty("width", dimensions.width());
        object.addProperty("height", dimensions.height());
        object.addProperty("eye_height", dimensions.eyeHeight());
    }

    private static JsonObject attributes(EntityType<? extends LivingEntity> type) {
        var supplier = DefaultAttributes.getSupplier(type);
        var output = new JsonObject();
        BuiltInRegistries.ATTRIBUTE.listElements().filter(supplier::hasAttribute).forEach(attribute -> {
            output.addProperty(attribute.key().identifier().getPath(), supplier.getBaseValue(attribute));
        });
        return output;
    }

    /**
     * The class of each kind shows only in the declared type of its constant: an instance would need a world.
     */
    private static Map<EntityType<?>, Class<?>> classes() {
        var output = new HashMap<EntityType<?>, Class<?>>();
        for (var field : EntityTypes.class.getDeclaredFields()) {
            if (field.getType() == EntityType.class && Modifier.isStatic(field.getModifiers())
                    && field.getGenericType() instanceof ParameterizedType declared
                    && declared.getActualTypeArguments()[0] instanceof Class<?> kind) {
                EntityType<?> type = Hidden.field(EntityTypes.class, field.getName(), null);
                output.put(type, kind);
            }
        }
        for (var type : BuiltInRegistries.ENTITY_TYPE) {
            if (!output.containsKey(type)) {
                throw new IllegalStateException("EntityTypes does not say which class " + type + " has");
            }
        }
        return output;
    }

    /**
     * The nearest class with a size of its own for its young ones, which is the one that its code asks. Kinds that
     * only scale the adult size do that in an instance, so they are left out.
     */
    private static Optional<EntityDimensions> young(Class<?> kind) {
        for (var owner = kind; owner != LivingEntity.class; owner = owner.getSuperclass()) {
            var declared = Arrays.stream(owner.getDeclaredFields())
                .map(field -> field.getName())
                .filter(YOUNG_FIELDS::contains)
                .findFirst();
            if (declared.isPresent()) {
                return Optional.of(Hidden.field(owner, declared.get(), null));
            }
        }
        return Optional.empty();
    }

    private static String placementName(SpawnPlacementType placement) {
        for (var field : SpawnPlacementTypes.class.getDeclaredFields()) {
            if (Hidden.field(SpawnPlacementTypes.class, field.getName(), null) == placement) {
                return field.getName().toLowerCase(Locale.ROOT);
            }
        }
        throw new IllegalStateException("SpawnPlacementTypes does not name " + placement);
    }

    @SuppressWarnings("unchecked")
    private static EntityType<? extends LivingEntity> living(EntityType<?> type) {
        return (EntityType<? extends LivingEntity>) type;
    }
}
