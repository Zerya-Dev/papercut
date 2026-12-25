package mpt.player;

import com.google.gson.JsonObject;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;
import net.minecraft.core.HolderLookup;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientboundPlaceGhostRecipePacket;
import net.minecraft.network.protocol.game.ClientboundRecipeBookAddPacket;
import net.minecraft.network.protocol.game.ClientboundRecipeBookRemovePacket;
import net.minecraft.network.protocol.game.ServerboundPlaceRecipePacket;
import net.minecraft.util.context.ContextMap;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.display.RecipeDisplay;
import net.minecraft.world.item.crafting.display.RecipeDisplayId;

/** The recipe book of one player. Servers number recipes as they like, so tests name them by what they make. */
final class Recipes {
    private final Consumer<JsonObject> probes;
    private final HolderLookup.Provider registries;
    private final Map<RecipeDisplayId, ItemStack> known = new LinkedHashMap<>();

    Recipes(Consumer<JsonObject> probes, HolderLookup.Provider registries) {
        this.probes = probes;
        this.registries = registries;
    }

    boolean handle(Packet<?> packet) {
        switch (packet) {
            case ClientboundRecipeBookAddPacket p -> {
                if (p.replace()) {
                    known.clear();
                }
                for (var entry : p.entries()) {
                    ItemStack made = made(entry.contents().display());
                    known.put(entry.contents().id(), made);
                    JsonObject probe = probe("add", made);
                    probe.addProperty("announced", entry.notification());
                    probes.accept(probe);
                }
            }
            case ClientboundRecipeBookRemovePacket p -> {
                for (RecipeDisplayId id : p.recipes()) {
                    ItemStack made = known.remove(id);
                    if (made != null) {
                        probes.accept(probe("remove", made));
                    }
                }
            }
            case ClientboundPlaceGhostRecipePacket p -> probes.accept(probe("ghost", made(p.recipeDisplay())));
            default -> {
                return false;
            }
        }
        return true;
    }

    ServerboundPlaceRecipePacket place(int window, String item, boolean all) throws RequestError {
        RecipeDisplayId recipe = known.keySet().stream()
            .filter(id -> Items.nameOf(known.get(id)).equals(item))
            .findFirst()
            .orElseThrow(() -> RequestError.invalid("no known recipe makes " + item));
        return new ServerboundPlaceRecipePacket(window, recipe, all);
    }

    private static ItemStack made(RecipeDisplay display) {
        return display.result().resolveForFirstStack(ContextMap.EMPTY);
    }

    private JsonObject probe(String change, ItemStack made) {
        var probe = new JsonObject();
        probe.addProperty("kind", "recipe");
        probe.addProperty("change", change);
        Items.describe(probe, made, registries);
        return probe;
    }
}
