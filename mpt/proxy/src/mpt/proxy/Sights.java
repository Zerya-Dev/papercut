package mpt.proxy;

import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientboundBlockUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundContainerSetContentPacket;
import net.minecraft.network.protocol.game.ClientboundContainerSetSlotPacket;
import net.minecraft.network.protocol.game.ClientboundSectionBlocksUpdatePacket;
import net.minecraft.network.protocol.game.ClientboundSetHeldSlotPacket;
import net.minecraft.network.protocol.game.ClientboundSetPlayerInventoryPacket;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;

/** What a server shows a player, as far as `mpt codegen` needs it. */
final class Sights {
    static final int HOTBAR_START = 36;
    private static final int HOTBAR_SIZE = 9;

    private Sights() {}

    static List<JsonObject> of(Packet<?> packet) {
        List<JsonObject> sights = new ArrayList<>();
        switch (packet) {
            case null -> {}
            case ClientboundBlockUpdatePacket update -> sights.add(block(update.getPos(), update.getBlockState()));
            case ClientboundSectionBlocksUpdatePacket update -> update.runUpdates((pos, state) -> sights.add(block(pos, state)));
            case ClientboundSetHeldSlotPacket held -> sights.add(slot(held.slot()));
            case ClientboundSetPlayerInventoryPacket set -> sights.add(item(set.slot(), set.contents()));
            case ClientboundContainerSetSlotPacket set when set.getContainerId() == 0 ->
                sights.add(item(set.getSlot() - HOTBAR_START, set.getItem()));
            case ClientboundContainerSetContentPacket set when set.containerId() == 0 -> {
                for (int slot = 0; slot < HOTBAR_SIZE && HOTBAR_START + slot < set.items().size(); slot++) {
                    sights.add(item(slot, set.items().get(HOTBAR_START + slot)));
                }
            }
            default -> {}
        }
        return sights;
    }

    private static JsonObject block(BlockPos pos, BlockState state) {
        JsonObject sight = Deeds.deed("block");
        sight.add("pos", Deeds.pos(pos));
        sight.addProperty("state", Describe.block(state));
        sight.addProperty("short", withoutDefaults(state));
        return sight;
    }

    private static String withoutDefaults(BlockState state) {
        List<String> properties = new ArrayList<>();
        for (Property<?> property : state.getProperties()) {
            if (!state.getValue(property).equals(state.getBlock().defaultBlockState().getValue(property))) {
                properties.add(property.getName() + "=" + value(state, property));
            }
        }
        Collections.sort(properties);
        String name = Describe.name(BuiltInRegistries.BLOCK.getKey(state.getBlock()));
        return properties.isEmpty() ? name : name + "[" + String.join(",", properties) + "]";
    }

    private static <T extends Comparable<T>> String value(BlockState state, Property<T> property) {
        return property.getName(state.getValue(property));
    }

    static JsonObject slot(int slot) {
        JsonObject event = Deeds.deed("slot");
        event.addProperty("slot", slot);
        return event;
    }

    static JsonObject item(int slot, ItemStack stack) {
        JsonObject event = Deeds.deed("item");
        event.addProperty("slot", slot);
        event.addProperty("item", stack.isEmpty() ? "" : Describe.name(BuiltInRegistries.ITEM.getKey(stack.getItem())));
        event.addProperty("count", stack.getCount());
        event.addProperty("plain", stack.getComponentsPatch().isEmpty());
        return event;
    }
}
