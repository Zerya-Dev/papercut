package mpt.player;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.ComponentContents;
import net.minecraft.network.chat.Style;
import net.minecraft.network.chat.contents.PlainTextContents;
import net.minecraft.network.chat.contents.TranslatableContents;

/** A message without the words of the game: keys, arguments and looks, see "Messages" in mpt/docs/protocol.md. */
final class Messages {
    /** Text of one look is one part, however the server cut it. `says` is null for literal text. */
    private record Part(String looks, String literal, String says) {}

    static String describe(Component message) {
        return describe(message, Style.EMPTY);
    }

    private static String describe(Component message, Style around) {
        List<Part> parts = new ArrayList<>();
        addParts(message, around, around, parts);
        return parts.isEmpty() ? "''" : parts.stream()
            .map(part -> part.looks() + (part.says() == null ? quoted(part.literal()) : part.says()))
            .collect(Collectors.joining(" + "));
    }

    private static void addParts(Component component, Style outer, Style around, List<Part> parts) {
        Style style = component.getStyle().applyTo(outer);
        String looks = looks(style, around);
        if (!(component.getContents() instanceof PlainTextContents text)) {
            parts.add(new Part(looks, null, says(component.getContents(), style)));
        } else if (!parts.isEmpty() && parts.getLast().says() == null && parts.getLast().looks().equals(looks)) {
            parts.set(parts.size() - 1, new Part(looks, parts.getLast().literal() + text.text(), null));
        } else if (!text.text().isEmpty()) {
            parts.add(new Part(looks, text.text(), null));
        }
        for (Component next : component.getSiblings()) {
            addParts(next, style, around, parts);
        }
    }

    private static String says(ComponentContents contents, Style style) {
        if (!(contents instanceof TranslatableContents key)) {
            return quoted(contents.toString());
        }
        return key.getKey() + arguments(key, style) + (key.getFallback() == null ? "" : " or " + quoted(key.getFallback()));
    }

    private static String arguments(TranslatableContents key, Style style) {
        return key.getArgs().length == 0 ? "" : Arrays.stream(key.getArgs())
            .map(argument -> argument(argument, style))
            .collect(Collectors.joining(", ", "(", ")"));
    }

    private static String argument(Object argument, Style style) {
        return switch (argument) {
            case Component component -> describe(component, style);
            case String text -> quoted(text);
            default -> argument.toString();
        };
    }

    /** Only what differs from the text around it. */
    private static String looks(Style style, Style around) {
        var looks = new StringBuilder();
        if (style.getColor() != null && !style.getColor().equals(around.getColor())) {
            looks.append(style.getColor().serialize()).append(' ');
        }
        add(looks, "bold", style.isBold(), around.isBold());
        add(looks, "italic", style.isItalic(), around.isItalic());
        add(looks, "underlined", style.isUnderlined(), around.isUnderlined());
        add(looks, "struck", style.isStrikethrough(), around.isStrikethrough());
        add(looks, "obfuscated", style.isObfuscated(), around.isObfuscated());
        return looks.toString();
    }

    private static void add(StringBuilder looks, String name, boolean is, boolean was) {
        if (is != was) {
            looks.append(is ? name : "not " + name).append(' ');
        }
    }

    private static String quoted(String text) {
        return "'" + text.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    private Messages() {}
}
