package mpt.generator;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/** In the order in which they are made. */
enum Layer {
    STARTS, REFERENCES, NOISE_BIOMES, BIOMES, DENSITY, SUBSTANCES, CARVING_MASK, TERRAIN, FLUID_UPDATES, HEIGHTMAPS, STRUCTURE_MOBS, FEATURES, LIGHT, BLOCK_ENTITIES, UPDATES, MOBS;

    static Layer of(String name) throws InvalidRequest {
        return Arrays.stream(values()).filter(layer -> layer.text().equals(name)).findFirst()
            .orElseThrow(() -> new InvalidRequest("unsupported", "unknown layer " + name));
    }

    static List<String> names() {
        return Arrays.stream(values()).map(Layer::text).toList();
    }

    private String text() {
        return name().toLowerCase(Locale.ROOT).replace('_', '-');
    }
}
