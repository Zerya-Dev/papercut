import java.util.List;
import java.util.Map;

/** Writes a float with all digits of its exact value, which Java would shorten. */
class Json {
    static String of(Object value) {
        return switch (value) {
            case Map<?, ?> map -> join("{", map.entrySet().stream().map(each -> quoted(each.getKey()) + ":" + of(each.getValue())).toList(), "}");
            case List<?> list -> join("[", list.stream().map(Json::of).toList(), "]");
            case Float number when number.isNaN() || number.isInfinite() -> quoted(number);
            case Float number -> String.valueOf(number.doubleValue());
            case Number number -> number.toString();
            case Boolean truth -> truth.toString();
            default -> quoted(value);
        };
    }

    private static String quoted(Object text) {
        return "\"" + text.toString().replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n").replace("\t", "\\t") + "\"";
    }

    private static String join(String start, List<String> parts, String end) {
        return start + String.join(",", parts) + end;
    }
}
