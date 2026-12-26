import com.google.gson.Gson;
import java.io.PrintStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

/** Runs the same code of the game in real Java and writes what comes out of it as JSON. */
public class Judge {
    public static void main(String[] arguments) throws Exception {
        PrintStream out = System.out;
        // The game logs to the standard output.
        System.setOut(System.err);
        Object result = switch (arguments[0]) {
            case "shapes" -> Shapes.all();
            case "movements" -> new Movements(moments(arguments[1])).all();
            case "drawings" -> new Drawings(moments(arguments[1])).all();
            default -> throw new IllegalArgumentException(arguments[0]);
        };
        out.println(Json.of(result));
        out.flush();
        System.exit(0);
    }

    private static Map<?, ?> moments(String path) throws Exception {
        return new Gson().fromJson(Files.readString(Path.of(path)), Map.class);
    }
}
