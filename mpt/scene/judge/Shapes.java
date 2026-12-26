import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.client.model.geom.LayerDefinitions;
import net.minecraft.client.model.geom.ModelPart;

class Shapes {
    static Map<String, Object> all() throws Exception {
        Map<String, Object> layers = new TreeMap<>();
        for (var layer : LayerDefinitions.createRoots().entrySet()) layers.put(layer.getKey().toString(), part(layer.getValue().bakeRoot()));
        return layers;
    }

    static List<Object> pose(ModelPart part) {
        return List.of(part.x, part.y, part.z, part.xRot, part.yRot, part.zRot, part.xScale, part.yScale, part.zScale);
    }

    static Map<String, ModelPart> children(ModelPart part) throws Exception {
        Map<String, ModelPart> children = new TreeMap<>();
        for (var child : ((Map<?, ?>) Fields.read(part, "children")).entrySet()) children.put((String) child.getKey(), (ModelPart) child.getValue());
        return children;
    }

    private static Map<String, Object> part(ModelPart part) throws Exception {
        Map<String, Object> children = new TreeMap<>();
        for (var child : children(part).entrySet()) children.put(child.getKey(), part(child.getValue()));
        List<Object> cubes = new ArrayList<>();
        for (Object cube : (List<?>) Fields.read(part, "cubes")) cubes.add(cube((ModelPart.Cube) cube));
        return Map.of("pose", pose(part), "visible", part.visible, "cubes", cubes, "children", children);
    }

    private static Map<String, Object> cube(ModelPart.Cube cube) {
        List<Object> sides = new ArrayList<>();
        for (var side : cube.polygons) {
            List<Object> corners = new ArrayList<>();
            for (var corner : side.vertices()) {
                corners.add(Map.of("x", corner.x(), "y", corner.y(), "z", corner.z(), "u", corner.u(), "v", corner.v()));
            }
            var normal = side.normal();
            sides.add(Map.of("normal", List.of(normal.x(), normal.y(), normal.z()), "corners", corners));
        }
        return Map.of("from", List.of(cube.minX, cube.minY, cube.minZ), "to", List.of(cube.maxX, cube.maxY, cube.maxZ), "sides", sides);
    }
}
