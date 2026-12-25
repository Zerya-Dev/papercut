package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;
import com.mojang.authlib.GameProfile;
import com.mojang.datafixers.util.Either;
import com.mojang.datafixers.util.Pair;
import com.mojang.serialization.Codec;
import com.mojang.serialization.JsonOps;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.ByteBufUtil;
import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.RecordComponent;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.Collection;
import java.util.Collections;
import java.util.HexFormat;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalInt;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.commands.arguments.SerializableArgument;
import net.minecraft.commands.arguments.SerializableArgumentTypes;
import net.minecraft.commands.suggestions.SerializableCustomSuggestion;
import net.minecraft.commands.suggestions.SerializableSuggestionTypes;
import net.minecraft.core.Holder;
import net.minecraft.core.HolderSet;
import net.minecraft.core.Registry;
import net.minecraft.core.SectionPos;
import net.minecraft.core.Vec3i;
import net.minecraft.core.component.DataComponentPatch;
import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.core.particles.ParticleTypes;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.nbt.Tag;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.ComponentSerialization;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.ResourceKey;
import net.minecraft.tags.TagKey;
import net.minecraft.util.StringRepresentable;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.phys.Vec3;

/** Turns any decoded object into JSON: names instead of numbers, and the private fields of Mojang's classes otherwise. */
final class Describe {
    private static final int INLINE_BYTES = 64;
    private static final Map<Class<?>, List<Field>> FIELDS = new ConcurrentHashMap<>();
    private static final Map<Object, String> BUILT_IN = new IdentityHashMap<>();

    private final Registries registries;
    private final Set<Object> path = Collections.newSetFromMap(new IdentityHashMap<>());

    Describe(Registries registries) {
        this.registries = registries;
        synchronized (BUILT_IN) {
            if (BUILT_IN.isEmpty()) {
                BuiltInRegistries.REGISTRY.forEach(Describe::remember);
            }
        }
    }

    private static <T> void remember(Registry<T> registry) {
        registry.listElements().forEach(holder -> {
            if (!(holder.value() instanceof Enum)) {
                BUILT_IN.putIfAbsent(holder.value(), name(holder.key().identifier()));
            }
        });
    }

    static String name(Identifier id) {
        return id.getNamespace().equals("minecraft") ? id.getPath() : id.toString();
    }

    static String block(BlockState state) {
        List<String> properties = new ArrayList<>();
        for (Property<?> property : state.getProperties()) {
            properties.add(property.getName() + "=" + value(state, property));
        }
        Collections.sort(properties);
        String name = name(BuiltInRegistries.BLOCK.getKey(state.getBlock()));
        return properties.isEmpty() ? name : name + "[" + String.join(",", properties) + "]";
    }

    private static <T extends Comparable<T>> String value(BlockState state, Property<T> property) {
        return property.getName(state.getValue(property));
    }

    JsonElement of(Object value) {
        return switch (value) {
            case null -> JsonNull.INSTANCE;
            case JsonElement json -> json;
            case Boolean bool -> new JsonPrimitive(bool);
            case Float number when !Float.isFinite(number) -> new JsonPrimitive(number.toString());
            case Double number when !Double.isFinite(number) -> new JsonPrimitive(number.toString());
            case Number number -> new JsonPrimitive(number);
            case Character character -> new JsonPrimitive(character);
            case CharSequence text -> new JsonPrimitive(text.toString());
            case Optional<?> optional -> of(optional.orElse(null));
            case OptionalInt optional -> optional.isPresent() ? new JsonPrimitive(optional.getAsInt()) : JsonNull.INSTANCE;
            case Identifier id -> new JsonPrimitive(name(id));
            case ResourceKey<?> key -> new JsonPrimitive(name(key.identifier()));
            case TagKey<?> key -> new JsonPrimitive("#" + name(key.location()));
            case UUID uuid -> new JsonPrimitive(uuid.toString());
            case BlockState state -> new JsonPrimitive(block(state));
            case Holder<?> holder -> holder.unwrapKey().map(key -> of((Object) key)).orElseGet(() -> of(holder.value()));
            case HolderSet<?> set -> set.unwrap().map(this::of, this::of);
            case ChunkPos pos -> numbers(pos.x(), pos.z());
            case SectionPos pos -> numbers(pos.x(), pos.y(), pos.z());
            case Vec3i pos -> numbers(pos.getX(), pos.getY(), pos.getZ());
            case Vec3 pos -> array(List.of(pos.x, pos.y, pos.z));
            case Tag tag -> new JsonPrimitive(tag.toString());
            case Component text -> text(text);
            case ItemStack stack -> stack(stack);
            case ParticleOptions particle when !BUILT_IN.containsKey(particle) -> encoded(ParticleTypes.CODEC, particle);
            case SerializableArgument<?> argument -> encoded(SerializableArgumentTypes.CODEC, argument);
            case SerializableCustomSuggestion suggestion -> encoded(SerializableSuggestionTypes.CODEC, suggestion);
            case DataComponentPatch patch -> encoded(DataComponentPatch.CODEC, patch);
            case SynchedEntityData.DataValue<?> data -> entityData(data);
            case byte[] bytes -> bytes(bytes);
            case ByteBuf buffer -> bytes(ByteBufUtil.getBytes(buffer));
            case BitSet bits -> array(bits.stream().boxed().toList());
            case Either<?, ?> either -> of((Object) either.map(left -> left, right -> right));
            case Pair<?, ?> pair -> array(Arrays.asList(pair.getFirst(), pair.getSecond()));
            case GameProfile profile -> profile(profile);
            case Map<?, ?> map -> map(map);
            case Set<?> set -> sorted(set);
            case Enum<?> constant -> new JsonPrimitive(constant(constant));
            default -> other(value);
        };
    }

    private JsonElement other(Object value) {
        String builtIn = BUILT_IN.get(value);
        if (builtIn != null) {
            return new JsonPrimitive(builtIn);
        }
        if (!path.add(value)) {
            throw new IllegalStateException(value.getClass().getSimpleName() + " contains itself");
        }
        try {
            if (value instanceof Iterable<?> items) {
                return array(items);
            }
            if (value.getClass().isArray()) {
                JsonArray array = new JsonArray();
                for (int i = 0; i < Array.getLength(value); i++) {
                    array.add(of(Array.get(value, i)));
                }
                return array;
            }
            return fields(value);
        } finally {
            path.remove(value);
        }
    }

    private JsonElement fields(Object value) {
        Class<?> type = value.getClass();
        if (type.isSynthetic() || type.isHidden() || type.getName().startsWith("java.")) {
            return new JsonPrimitive(type.getName().startsWith("java.") ? value.toString() : "<code>");
        }
        JsonObject object = new JsonObject();
        if (isVariant(type)) {
            object.addProperty("is", type.getSimpleName());
        }
        for (Field field : FIELDS.computeIfAbsent(type, Describe::fieldsOf)) {
            try {
                object.add(field.getName(), of(field.get(value)));
            } catch (IllegalAccessException e) {
                throw new IllegalStateException(e);
            }
        }
        return object;
    }

    /** Another class could stand in the same place, so its name is a part of the content. */
    private static boolean isVariant(Class<?> type) {
        return !Packet.class.isAssignableFrom(type) && (type.getInterfaces().length > 0
                || type.getSuperclass() != Object.class && type.getSuperclass() != Record.class);
    }

    private static List<Field> fieldsOf(Class<?> type) {
        List<Field> fields = new ArrayList<>();
        for (Class<?> c = type; c != null && c != Object.class && c != Record.class; c = c.getSuperclass()) {
            List<Field> own = new ArrayList<>();
            for (Field field : c.getDeclaredFields()) {
                if (!Modifier.isStatic(field.getModifiers()) && !field.isSynthetic()) {
                    field.setAccessible(true);
                    own.add(field);
                }
            }
            fields.addAll(0, own);
        }
        return fields;
    }

    private static String constant(Enum<?> constant) {
        return constant instanceof StringRepresentable named ? named.getSerializedName() : constant.name().toLowerCase(Locale.ROOT);
    }

    static JsonArray numbers(int... values) {
        JsonArray array = new JsonArray();
        for (int value : values) {
            array.add(value);
        }
        return array;
    }

    private JsonArray array(Iterable<?> items) {
        JsonArray array = new JsonArray();
        items.forEach(item -> array.add(of(item)));
        return array;
    }

    /** Mojang decodes these into hash collections, so the order on the wire is already lost. */
    private JsonArray sorted(Collection<?> items) {
        List<JsonElement> elements = new ArrayList<>();
        items.forEach(item -> elements.add(of(item)));
        elements.sort((a, b) -> a.toString().compareTo(b.toString()));
        JsonArray array = new JsonArray();
        elements.forEach(array::add);
        return array;
    }

    private JsonObject map(Map<?, ?> map) {
        Map<String, JsonElement> sorted = new java.util.TreeMap<>();
        map.forEach((key, item) -> {
            JsonElement name = of(key);
            sorted.put(name.isJsonPrimitive() ? name.getAsString() : name.toString(), of(item));
        });
        JsonObject object = new JsonObject();
        sorted.forEach(object::add);
        return object;
    }

    private static JsonElement bytes(byte[] bytes) {
        if (bytes.length <= INLINE_BYTES) {
            return new JsonPrimitive("0x" + HexFormat.of().formatHex(bytes));
        }
        return new JsonPrimitive(bytes.length + " bytes, sha256 " + Hash.of(bytes).substring(0, 16));
    }

    private JsonElement text(Component text) {
        JsonElement json = encoded(ComponentSerialization.CODEC, text);
        if (json.isJsonObject()) {
            JsonObject sorted = new JsonObject();
            new java.util.TreeMap<>(json.getAsJsonObject().asMap()).forEach(sorted::add);
            return sorted;
        }
        return json;
    }

    private JsonElement stack(ItemStack stack) {
        if (stack.isEmpty()) {
            return JsonNull.INSTANCE;
        }
        JsonObject object = new JsonObject();
        object.add("item", of(stack.typeHolder()));
        object.addProperty("count", stack.getCount());
        if (!stack.getComponentsPatch().isEmpty()) {
            object.add("components", of(stack.getComponentsPatch()));
        }
        return object;
    }

    private JsonElement entityData(SynchedEntityData.DataValue<?> data) {
        JsonObject object = new JsonObject();
        object.addProperty("id", data.id());
        object.add("value", of(data.value()));
        return object;
    }

    private JsonElement profile(GameProfile profile) {
        JsonObject object = new JsonObject();
        object.add("id", of(profile.id()));
        object.addProperty("name", profile.name());
        object.add("properties", sorted(profile.properties().values()));
        return object;
    }

    private <T> JsonElement encoded(Codec<T> codec, T value) {
        return codec.encodeStart(registries.access().createSerializationContext(JsonOps.INSTANCE), value).getOrThrow();
    }
}
