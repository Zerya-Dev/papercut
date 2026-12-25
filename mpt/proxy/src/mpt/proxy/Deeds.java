package mpt.proxy;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import java.util.Locale;
import java.util.Set;
import net.minecraft.core.BlockPos;
import net.minecraft.network.protocol.game.ServerboundAcceptTeleportationPacket;
import net.minecraft.network.protocol.game.ServerboundChatCommandPacket;
import net.minecraft.network.protocol.game.ServerboundChatCommandSignedPacket;
import net.minecraft.network.protocol.game.ServerboundChatPacket;
import net.minecraft.network.protocol.game.ServerboundMovePlayerPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerActionPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerInputPacket;
import net.minecraft.network.protocol.game.ServerboundSetCarriedItemPacket;
import net.minecraft.network.protocol.game.ServerboundSetCreativeModeSlotPacket;
import net.minecraft.network.protocol.game.ServerboundUseItemOnPacket;
import net.minecraft.network.protocol.game.ServerboundUseItemPacket;
import net.minecraft.world.phys.Vec3;

/** What a player does, in the words of MPT. The shapes are in `mpt/src/codegen/gateway.ts`. */
final class Deeds {
    /** Things that a test cannot say yet. */
    private static final Set<String> UNKNOWN = Set.of("interact", "attack", "container_click", "container_button_click", "sign_update",
            "edit_book", "rename_item", "select_trade", "set_beacon", "place_recipe", "set_command_block", "change_game_mode");

    private Deeds() {}

    /** Null when it is not a deed, such as the answer to a teleport. */
    static JsonObject of(Session.Decoded decoded) {
        return switch (decoded.packet()) {
            case null -> null;
            case ServerboundUseItemOnPacket use -> {
                BlockPos pos = use.hitResult().getBlockPos();
                JsonObject deed = deed("use");
                deed.addProperty("hand", use.hand().name().toLowerCase(Locale.ROOT));
                deed.add("pos", pos(pos));
                deed.addProperty("face", use.hitResult().getDirection().getSerializedName());
                deed.add("at", numbers(use.hitResult().getLocation().subtract(Vec3.atLowerCornerOf(pos))));
                yield deed;
            }
            case ServerboundUseItemPacket use -> {
                JsonObject deed = deed("use-item");
                deed.addProperty("hand", use.hand().name().toLowerCase(Locale.ROOT));
                yield deed;
            }
            case ServerboundPlayerActionPacket action -> {
                JsonObject deed = deed("dig");
                deed.addProperty("action", action.getAction().name().toLowerCase(Locale.ROOT));
                deed.add("pos", pos(action.getPos()));
                yield deed;
            }
            case ServerboundMovePlayerPacket move -> {
                JsonObject deed = deed("move");
                if (move.hasPosition()) {
                    deed.add("to", numbers(new Vec3(move.getX(0), move.getY(0), move.getZ(0))));
                }
                if (move.hasRotation()) {
                    look(deed, move.getYRot(0), move.getXRot(0));
                }
                yield deed;
            }
            case ServerboundAcceptTeleportationPacket accept -> {
                JsonObject deed = deed("move");
                deed.add("to", numbers(new Vec3(accept.x(), accept.y(), accept.z())));
                look(deed, accept.yRot(), accept.xRot());
                yield deed;
            }
            case ServerboundPlayerInputPacket input -> {
                JsonObject deed = deed("sneak");
                deed.addProperty("on", input.input().shift());
                yield deed;
            }
            case ServerboundSetCarriedItemPacket carried -> Sights.slot(carried.getSlot());
            case ServerboundSetCreativeModeSlotPacket creative -> Sights.item(creative.slotNum() - Sights.HOTBAR_START, creative.itemStack());
            case ServerboundChatPacket chat -> text("chat", chat.message());
            case ServerboundChatCommandPacket command -> text("command", command.command());
            case ServerboundChatCommandSignedPacket command -> text("command", command.command());
            default -> UNKNOWN.contains(decoded.name()) ? text("other", decoded.name()) : null;
        };
    }

    static JsonObject deed(String kind) {
        JsonObject deed = new JsonObject();
        deed.addProperty("kind", kind);
        return deed;
    }

    private static JsonObject text(String kind, String text) {
        JsonObject deed = deed(kind);
        deed.addProperty("text", text);
        return deed;
    }

    static JsonArray pos(BlockPos pos) {
        return Describe.numbers(pos.getX(), pos.getY(), pos.getZ());
    }

    private static JsonArray numbers(Vec3 place) {
        JsonArray array = new JsonArray();
        array.add(place.x);
        array.add(place.y);
        array.add(place.z);
        return array;
    }

    private static void look(JsonObject deed, float yaw, float pitch) {
        deed.addProperty("yaw", yaw);
        deed.addProperty("pitch", pitch);
    }
}
