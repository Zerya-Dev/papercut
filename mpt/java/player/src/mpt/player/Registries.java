package mpt.player;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Stream;
import net.minecraft.core.Registry;
import net.minecraft.core.Registry.PendingTags;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.RegistrySynchronization.PackedRegistryEntry;
import net.minecraft.core.component.DataComponentInitializers.PendingComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.RegistryDataLoader;
import net.minecraft.resources.RegistryDataLoader.NetworkedRegistryData;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.repository.KnownPack;
import net.minecraft.server.packs.repository.ServerPacksSource;
import net.minecraft.server.packs.resources.MultiPackResourceManager;
import net.minecraft.tags.TagLoader;
import net.minecraft.tags.TagNetworkSerialization.NetworkPayload;
import net.minecraft.util.Util;

/** The registries that a server sends while it configures a player. */
final class Registries {
    private static final class Vanilla {
        static final MultiPackResourceManager DATA =
            new MultiPackResourceManager(PackType.SERVER_DATA, List.of(ServerPacksSource.createVanillaPackSource().fullResources()));
        static final List<KnownPack> PACKS =
            DATA.listPacks().flatMap(pack -> pack.location().knownPackInfo().stream()).toList();
    }

    private record Received(
        Map<ResourceKey<? extends Registry<?>>, List<PackedRegistryEntry>> entries,
        Map<ResourceKey<? extends Registry<?>>, NetworkPayload> tags) {
        CompletableFuture<RegistryAccess.Frozen> load() {
            Map<ResourceKey<? extends Registry<?>>, NetworkedRegistryData> data = new HashMap<>();
            entries.forEach((registry, elements) ->
                data.put(registry, new NetworkedRegistryData(elements, tags.getOrDefault(registry, NetworkPayload.EMPTY))));
            RegistryAccess.Frozen builtIn = RegistryAccess.fromRegistryOfRegistries(BuiltInRegistries.REGISTRY);
            List<PendingTags<?>> builtInTags =
                builtIn.registries().<PendingTags<?>>map(entry -> pendingTags(entry.value())).toList();
            return RegistryDataLoader.load(
                    data,
                    Vanilla.DATA,
                    TagLoader.buildUpdatedLookups(builtIn, builtInTags),
                    RegistryDataLoader.SYNCHRONIZED_REGISTRIES,
                    Util.backgroundExecutor())
                .thenApply(synced -> combine(builtIn, builtInTags, synced));
        }

        private <T> PendingTags<T> pendingTags(Registry<T> registry) {
            return registry.prepareTagReload(tags.getOrDefault(registry.key(), NetworkPayload.EMPTY).resolve(registry));
        }
    }

    /** Almost every join gets the same registries, and building them is the slowest part of a join. */
    private static final Map<Received, CompletableFuture<RegistryAccess.Frozen>> BUILT = new ConcurrentHashMap<>();

    private final Map<ResourceKey<? extends Registry<?>>, List<PackedRegistryEntry>> entries = new HashMap<>();
    private Map<ResourceKey<? extends Registry<?>>, NetworkPayload> tags = Map.of();

    /** Tags and default item components of the built-in registries are bound to what this server sent. */
    static RegistryAccess.Frozen combine(RegistryAccess builtIn, List<PendingTags<?>> tags, RegistryAccess synced) {
        tags.forEach(PendingTags::apply);
        RegistryAccess.Frozen all = new RegistryAccess.ImmutableRegistryAccess(
            Stream.concat(builtIn.registries(), synced.registries()).<Registry<?>>map(entry -> entry.value()).toList()).freeze();
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(all).forEach(PendingComponents::apply);
        return all;
    }

    static void warmUp() {
        Vanilla.PACKS.size();
    }

    static MultiPackResourceManager vanilla() {
        return Vanilla.DATA;
    }

    /** The server may leave out the contents of entries from these packs. */
    static List<KnownPack> known(List<KnownPack> offered) {
        return offered.stream().filter(Vanilla.PACKS::contains).toList();
    }

    void add(ResourceKey<? extends Registry<?>> registry, List<PackedRegistryEntry> received) {
        entries.merge(registry, received, (a, b) -> Stream.concat(a.stream(), b.stream()).toList());
    }

    void setTags(Map<ResourceKey<? extends Registry<?>>, NetworkPayload> received) {
        tags = received;
    }

    /** How many entries and tags each registry got, and a hash of their names. The order of the entries gives them their numbers. */
    Map<String, String> describe(RegistryAccess built) {
        var described = new TreeMap<String, String>();
        Stream.concat(entries.keySet().stream(), tags.keySet().stream()).distinct().forEach(key ->
            described.put(key.identifier().toShortString(), describe(built.lookupOrThrow(key))));
        return described;
    }

    private static <T> String describe(Registry<T> registry) {
        List<String> names = registry.stream().map(entry -> registry.getKey(entry).toShortString()).toList();
        List<String> tags = registry.getTags().map(tag -> tag.key().location().toShortString() + tag.stream()
            .map(entry -> entry.unwrapKey().orElseThrow().identifier().toShortString()).sorted().toList()).sorted().toList();
        return "%d entries %08x, %d tags %08x".formatted(names.size(), names.hashCode(), tags.size(), tags.hashCode());
    }

    RegistryAccess build() {
        return BUILT.computeIfAbsent(new Received(Map.copyOf(entries), tags), received -> received.load()).join();
    }
}
