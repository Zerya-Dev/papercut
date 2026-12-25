package mpt.proxy;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ForkJoinPool;
import net.minecraft.SharedConstants;
import net.minecraft.core.Registry;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.RegistrySynchronization.PackedRegistryEntry;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.protocol.common.ClientboundUpdateTagsPacket;
import net.minecraft.network.protocol.configuration.ClientboundRegistryDataPacket;
import net.minecraft.resources.Identifier;
import net.minecraft.resources.RegistryDataLoader;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.RegistryLayer;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.repository.ServerPacksSource;
import net.minecraft.server.packs.resources.MultiPackResourceManager;
import net.minecraft.server.packs.resources.ResourceProvider;
import net.minecraft.tags.TagNetworkSerialization.NetworkPayload;

/** The registries of one connection, built from its configuration packets the way a client does. */
final class Registries {
    private static ResourceProvider vanilla;

    private final Map<ResourceKey<? extends Registry<?>>, List<PackedRegistryEntry>> entries = new HashMap<>();
    private final Map<ResourceKey<? extends Registry<?>>, NetworkPayload> tags = new HashMap<>();
    private RegistryAccess access = RegistryLayer.createRegistryAccess().compositeAccess();

    static synchronized void loadMinecraft() {
        if (vanilla == null) {
            SharedConstants.tryDetectVersion();
            Bootstrap.bootStrap();
            vanilla = new MultiPackResourceManager(PackType.SERVER_DATA,
                    List.of(ServerPacksSource.createVanillaPackSource().fullResources()));
        }
    }

    RegistryAccess access() {
        return access;
    }

    void add(ClientboundRegistryDataPacket packet) {
        entries.computeIfAbsent(packet.registry(), key -> new ArrayList<>()).addAll(packet.entries());
    }

    void add(ClientboundUpdateTagsPacket packet) {
        packet.tags().forEach((registry, payload) -> {
            tags.put(registry, payload);
            if (entries.isEmpty()) {
                access.lookup(registry).ifPresent(existing -> bind(existing, payload));
            }
        });
    }

    /** Tags name their members by number; this gives the names back. */
    List<String> memberNames(ResourceKey<? extends Registry<?>> registry, Iterable<Integer> ids) {
        List<PackedRegistryEntry> synced = entries.get(registry);
        Registry<?> existing = access.lookup(registry).orElse(null);
        List<String> names = new ArrayList<>();
        for (int id : ids) {
            Identifier name = null;
            if (synced != null) {
                name = id >= 0 && id < synced.size() ? synced.get(id).id() : null;
            } else if (existing != null) {
                name = existing.get(id).map(holder -> holder.key().identifier()).orElse(null);
            }
            names.add(name == null ? "#" + id + "?" : Describe.name(name));
        }
        return names;
    }

    void finish() {
        if (entries.isEmpty()) {
            return;
        }
        RegistryAccess.Frozen builtIn = RegistryAccess.fromRegistryOfRegistries(BuiltInRegistries.REGISTRY);
        tags.forEach((registry, payload) -> builtIn.lookup(registry).ifPresent(existing -> bind(existing, payload)));
        Map<ResourceKey<? extends Registry<?>>, RegistryDataLoader.NetworkedRegistryData> data = new HashMap<>();
        entries.forEach((registry, elements) -> data.put(registry,
                new RegistryDataLoader.NetworkedRegistryData(elements, tags.getOrDefault(registry, NetworkPayload.EMPTY))));
        RegistryAccess.Frozen synced = RegistryDataLoader.load(data, vanilla, List.copyOf(builtIn.listRegistries().toList()),
                RegistryDataLoader.SYNCHRONIZED_REGISTRIES, ForkJoinPool.commonPool()).join();
        access = RegistryLayer.createRegistryAccess().replaceFrom(RegistryLayer.WORLD, synced).compositeAccess();
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(access).forEach(pending -> pending.apply());
        entries.clear();
        tags.clear();
    }

    private static <T> void bind(Registry<T> registry, NetworkPayload payload) {
        registry.prepareTagReload(payload.resolve(registry)).apply();
    }
}
