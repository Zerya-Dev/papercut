package mpt.player;

import com.google.gson.JsonObject;
import it.unimi.dsi.fastutil.ints.Int2ObjectMaps;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.component.TypedDataComponent;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.HashedStack;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientboundContainerClosePacket;
import net.minecraft.network.protocol.game.ClientboundContainerSetContentPacket;
import net.minecraft.network.protocol.game.ClientboundContainerSetDataPacket;
import net.minecraft.network.protocol.game.ClientboundContainerSetSlotPacket;
import net.minecraft.network.protocol.game.ClientboundOpenScreenPacket;
import net.minecraft.network.protocol.game.ClientboundSetCursorItemPacket;
import net.minecraft.network.protocol.game.ClientboundSetHeldSlotPacket;
import net.minecraft.network.protocol.game.ClientboundSetPlayerInventoryPacket;
import net.minecraft.network.protocol.game.ServerboundContainerButtonClickPacket;
import net.minecraft.network.protocol.game.ServerboundContainerClickPacket;
import net.minecraft.network.protocol.game.ServerboundContainerClosePacket;
import net.minecraft.network.protocol.game.ServerboundContainerSlotStateChangedPacket;
import net.minecraft.network.protocol.game.ServerboundSelectBundleItemPacket;
import net.minecraft.util.HashOps;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.inventory.MenuType;
import net.minecraft.world.item.ItemStack;

/** What one player carries and the window it has open. */
final class Inventory {
    private static final int BESIDE_THE_WINDOW = -999;
    private static final String CURSOR = "player.cursor";
    private static final List<String> ARMOR = List.of("head", "chest", "legs", "feet");
    private static final List<String> OWN_WINDOW = ownWindow();
    private static final int CARRIED_SLOTS = 36;
    /** What a player carries and wears, in the order of the slots of vanilla's `Inventory`. */
    private static final int INVENTORY_SLOTS = 41;

    private static final class Window {
        final int id;
        final String name;
        /** Slots of the window itself that come after those of the player. */
        final int after;
        List<ItemStack> slots = new ArrayList<>();
        int state;

        Window(int id, String name, int after) {
            this.id = id;
            this.name = name;
            this.after = after;
        }

        /** Where the slots of the player begin. A lectern has none. */
        int ownSlots() {
            return id == 0 ? 0 : slots.size() > CARRIED_SLOTS ? slots.size() - CARRIED_SLOTS - after : slots.size();
        }

        boolean belongsToPlayer(int slot) {
            return id == 0 || slot >= ownSlots() && slot < slots.size() - after;
        }

        String nameOf(int slot) {
            return id == 0 ? OWN_WINDOW.get(slot) : carried(slot - ownSlots());
        }
    }

    private final Consumer<JsonObject> probes;
    private final HolderLookup.Provider registries;
    private final Map<String, ItemStack> items = new HashMap<>();
    private final Window own = new Window(0, "inventory", 0);
    private Window open;
    private int count;
    private int selected;

    Inventory(Consumer<JsonObject> probes, HolderLookup.Provider registries) {
        this.probes = probes;
        this.registries = registries;
    }

    private static List<String> ownWindow() {
        List<String> names = new ArrayList<>(List.of("player.crafting.result"));
        for (int i = 0; i < 4; i++) {
            names.add("player.crafting." + i);
        }
        ARMOR.forEach(piece -> names.add("armor." + piece));
        for (int i = 0; i < CARRIED_SLOTS; i++) {
            names.add(carried(i));
        }
        names.add("weapon.offhand");
        return names;
    }

    private static String carried(int slot) {
        return slot < 27 ? "inventory." + slot : "hotbar." + (slot - 27);
    }

    void startCountingAgain() {
        count = 0;
    }

    boolean handle(Packet<?> packet) {
        switch (packet) {
            case ClientboundOpenScreenPacket p -> {
                closed();
                count++;
                open = new Window(p.getContainerId(), count == 1 ? "window" : "window#" + count, p.getType() == MenuType.CRAFTER_3x3 ? 1 : 0);
                JsonObject probe = window(open, "open");
                probe.addProperty("type", BuiltInRegistries.MENU.getKey(p.getType()).toShortString());
                probe.addProperty("title", p.getTitle().getString());
                probes.accept(probe);
            }
            case ClientboundContainerSetContentPacket p -> {
                Window window = byId(p.containerId());
                if (window != null) {
                    window.state = p.stateId();
                    while (window.slots.size() < p.items().size()) {
                        window.slots.add(ItemStack.EMPTY);
                    }
                    for (int i = 0; i < p.items().size(); i++) {
                        set(window, i, p.items().get(i));
                    }
                    carry(CURSOR, p.carriedItem());
                }
            }
            case ClientboundContainerSetSlotPacket p -> {
                Window window = byId(p.getContainerId());
                if (window != null && p.getSlot() >= 0) {
                    window.state = p.getStateId();
                    set(window, p.getSlot(), p.getItem());
                }
            }
            case ClientboundContainerSetDataPacket p -> {
                if (open != null && open.id == p.getContainerId()) {
                    JsonObject probe = window(open, "value");
                    probe.addProperty("index", p.getId());
                    probe.addProperty("value", p.getValue());
                    probes.accept(probe);
                }
            }
            case ClientboundSetPlayerInventoryPacket p -> carry(byInventoryIndex(p.slot()), p.contents());
            case ClientboundSetHeldSlotPacket p -> select(p.slot());
            case ClientboundSetCursorItemPacket p -> carry(CURSOR, p.contents());
            case ClientboundContainerClosePacket p -> closed();
            default -> {
                return false;
            }
        }
        return true;
    }

    /** The server does not send back what a creative player puts into a slot. */
    void carry(String slot, ItemStack stack) {
        ItemStack before = items.getOrDefault(slot, ItemStack.EMPTY);
        if (ItemStack.matches(before, stack)) {
            return;
        }
        items.put(slot, stack.copy());
        var probe = new JsonObject();
        probe.addProperty("kind", "inventory");
        probe.addProperty("slot", slot);
        Items.describe(probe, stack, registries);
        probes.accept(probe);
    }

    int selected() {
        return selected;
    }

    void select(int slot) {
        selected = slot;
    }

    /** Buckets look for fluids themselves, which the crosshair passes through. */
    boolean heldItemAimsItself() {
        ItemStack held = at(selected);
        return held.is(net.minecraft.world.item.Items.BUCKET) || held.is(net.minecraft.world.item.Items.WATER_BUCKET)
            || held.is(net.minecraft.world.item.Items.LAVA_BUCKET);
    }

    Map<String, Object> describe() {
        List<Map<String, Object>> filled = new ArrayList<>();
        for (int slot = 0; slot < INVENTORY_SLOTS; slot++) {
            ItemStack stack = at(slot);
            if (!stack.isEmpty()) {
                String item = BuiltInRegistries.ITEM.getKey(stack.getItem()).toShortString();
                filled.add(Map.of("slot", slot, "item", item, "count", stack.getCount()));
            }
        }
        return Map.of("selected", selected, "items", filled);
    }

    private ItemStack at(int slot) {
        return items.getOrDefault(byInventoryIndex(slot), ItemStack.EMPTY);
    }

    /** Says that the click changed nothing, so that the server tells what it really did. */
    ServerboundContainerClickPacket click(String windowName, String slot, int button, String input) throws RequestError {
        Window window = byName(windowName);
        ContainerInput kind;
        try {
            kind = ContainerInput.valueOf(input.toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw RequestError.invalid("unknown kind of click " + input);
        }
        return new ServerboundContainerClickPacket(window.id, window.state, (short) numberOf(window, slot), (byte) button, kind,
            Int2ObjectMaps.emptyMap(), HashedStack.create(items.getOrDefault(CURSOR, ItemStack.EMPTY), this::hash));
    }

    private int hash(TypedDataComponent<?> component) {
        return component.encodeValue(registries.createSerializationContext(HashOps.CRC32C_INSTANCE)).getOrThrow().asInt();
    }

    ServerboundContainerButtonClickPacket press(String windowName, int button) throws RequestError {
        return new ServerboundContainerButtonClickPacket(byName(windowName).id, button);
    }

    ServerboundContainerSlotStateChangedPacket shut(String windowName, int slot, boolean shut) throws RequestError {
        return new ServerboundContainerSlotStateChangedPacket(slot, byName(windowName).id, !shut);
    }

    int idOf(String windowName) throws RequestError {
        return byName(windowName).id;
    }

    ServerboundSelectBundleItemPacket choose(String windowName, String slot, int index) throws RequestError {
        return new ServerboundSelectBundleItemPacket(numberOf(byName(windowName), slot), index);
    }

    ServerboundContainerClosePacket close(String windowName) throws RequestError {
        Window window = byName(windowName);
        closed();
        return new ServerboundContainerClosePacket(window.id);
    }

    private void closed() {
        if (open != null) {
            probes.accept(window(open, "close"));
            open = null;
        }
        carry(CURSOR, ItemStack.EMPTY);
    }

    private void set(Window window, int slot, ItemStack stack) {
        while (window.slots.size() <= slot) {
            window.slots.add(ItemStack.EMPTY);
        }
        ItemStack before = window.slots.set(slot, stack.copy());
        if (window.belongsToPlayer(slot)) {
            carry(window.nameOf(slot), stack);
        } else if (!ItemStack.matches(before, stack)) {
            JsonObject probe = window(window, "slot");
            probe.addProperty("slot", slot);
            Items.describe(probe, stack, registries);
            probes.accept(probe);
        }
    }

    private static int numberOf(Window window, String slot) throws RequestError {
        if (slot.equals("outside")) {
            return BESIDE_THE_WINDOW;
        }
        if (slot.matches("-?\\d+")) {
            return Integer.parseInt(slot);
        }
        int slots = window.id == 0 ? OWN_WINDOW.size() : window.slots.size();
        for (int i = window.ownSlots(); i < slots; i++) {
            if (window.belongsToPlayer(i) && window.nameOf(i).equals(slot)) {
                return i;
            }
        }
        throw RequestError.invalid(window.name + " has no slot " + slot);
    }

    private static String byInventoryIndex(int slot) {
        return slot < 9 ? "hotbar." + slot
            : slot < CARRIED_SLOTS ? "inventory." + (slot - 9)
            : slot < 40 ? "armor." + ARMOR.get(39 - slot)
            : slot == 40 ? "weapon.offhand" : "inventory_index." + slot;
    }

    private Window byId(int id) {
        return id == 0 ? own : open != null && open.id == id ? open : null;
    }

    private Window byName(String name) throws RequestError {
        if (name.equals(own.name)) {
            return own;
        }
        if (open == null || !open.name.equals(name)) {
            throw RequestError.invalid(name + " is not open");
        }
        return open;
    }

    private static JsonObject window(Window window, String change) {
        var probe = new JsonObject();
        probe.addProperty("kind", "window");
        probe.addProperty("window", window.name);
        probe.addProperty("change", change);
        return probe;
    }
}
