package mpt.player;

import java.io.IOException;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassTransform;
import java.lang.classfile.CodeTransform;
import java.lang.classfile.instruction.InvokeInstruction;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * What the build runs to change one class of the game for the player. The game computes the shapes of every block state
 * when it starts, which takes half of that time, and a player here only names blocks. Blocks with a dynamic shape are
 * left out of it, so in the changed class every block is one.
 */
final class WithoutShapes {
    private static final String STATE = "net/minecraft/world/level/block/state/BlockBehaviour$BlockStateBase.class";

    public static void main(String[] args) throws IOException {
        byte[] original;
        try (var in = WithoutShapes.class.getClassLoader().getResourceAsStream(STATE)) {
            original = in.readAllBytes();
        }
        int[] changed = {0};
        CodeTransform everyShapeIsDynamic = (code, element) -> {
            code.with(element);
            if (element instanceof InvokeInstruction call && call.name().equalsString("hasDynamicShape")) {
                code.pop().iconst_1();
                changed[0]++;
            }
        };
        var file = ClassFile.of();
        byte[] result = file.transformClass(file.parse(original), ClassTransform.transformingMethodBodies(
            method -> method.methodName().equalsString("initCache"), everyShapeIsDynamic));
        if (changed[0] != 1) {
            throw new IllegalStateException("the game computes its shapes in another way than before, see WithoutShapes.java");
        }
        Path target = Path.of(args[0], STATE);
        Files.createDirectories(target.getParent());
        Files.write(target, result);
    }

    private WithoutShapes() {}
}
