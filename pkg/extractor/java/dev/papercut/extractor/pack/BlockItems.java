package dev.papercut.extractor.pack;

import com.google.gson.JsonObject;
import dev.papercut.extractor.PackKind;
import java.util.LinkedHashMap;
import java.util.Map;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.item.BannerItem;
import net.minecraft.world.item.BlockItem;
import net.minecraft.world.item.DoubleHighBlockItem;
import net.minecraft.world.item.GameMasterBlockItem;
import net.minecraft.world.item.HangingSignItem;
import net.minecraft.world.item.PlaceOnFluidBlockItem;
import net.minecraft.world.item.PlayerHeadItem;
import net.minecraft.world.item.ScaffoldingBlockItem;
import net.minecraft.world.item.SolidBucketItem;
import net.minecraft.world.item.StandingAndWallBlockItem;
import net.minecraft.world.level.block.Block;

/** Items that place a block, and how. */
public final class BlockItems implements PackKind {
    @Override
    public Map<String, JsonObject> extract() {
        var output = new LinkedHashMap<String, JsonObject>();
        for (var item : BuiltInRegistries.ITEM) {
            if (item instanceof BlockItem placing) {
                var file = new JsonObject();
                file.addProperty("id", BuiltInRegistries.ITEM.getId(item));
                file.addProperty("places", name(placing.getBlock()));
                if (placing instanceof StandingAndWallBlockItem) {
                    file.addProperty("wall", name(Hidden.field(StandingAndWallBlockItem.class, "wallBlock", placing)));
                }
                var kind = kind(placing);
                if (!kind.equals("plain")) {
                    file.addProperty("kind", kind);
                }
                output.put("item/" + BuiltInRegistries.ITEM.getKey(item).getPath(), file);
            }
        }
        return output;
    }

    private static String kind(BlockItem item) {
        return switch (item) {
            case BannerItem banner -> "banner";
            case HangingSignItem sign -> "hanging_sign";
            case PlayerHeadItem head -> "player_head";
            case StandingAndWallBlockItem torch -> "standing_or_wall";
            case DoubleHighBlockItem door -> "two_high";
            case GameMasterBlockItem command -> "operator";
            case PlaceOnFluidBlockItem lily -> "on_fluid";
            case ScaffoldingBlockItem scaffolding -> "scaffolding";
            case SolidBucketItem bucket -> "bucket";
            default -> "plain";
        };
    }

    private static String name(Block block) {
        return BuiltInRegistries.BLOCK.getKey(block).toString();
    }
}
