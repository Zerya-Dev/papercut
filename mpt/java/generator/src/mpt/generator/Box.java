package mpt.generator;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

/** The values of one layer of a chunk: x outermost, then z, then y from the bottom up. */
final class Box implements Values {
    private final int[] from;
    private final int[] size;
    private final int step;
    private final int bytes;
    private final int[] values;
    /** Null when the values are numbers and not places in this list. */
    private final List<String> names;

    interface Numbers {
        int at(int x, int y, int z);
    }

    interface Things<T> {
        T at(int x, int y, int z);
    }

    private Box(int[] from, int[] size, int step, int bytes, List<String> names, Numbers numbers) {
        this.from = from;
        this.size = size;
        this.step = step;
        this.bytes = bytes;
        this.names = names;
        values = new int[size[0] * size[1] * size[2]];
        var index = 0;
        for (var x = 0; x < size[0]; x++) {
            for (var z = 0; z < size[2]; z++) {
                for (var y = 0; y < size[1]; y++) {
                    values[index++] = numbers.at(x, y, z);
                }
            }
        }
    }

    /** Numbers of one or four bytes. */
    static Box ofNumbers(int[] from, int[] size, int bytes, Numbers numbers) {
        return new Box(from, size, 1, bytes, null, numbers);
    }

    static <T> Box ofNames(int[] from, int[] size, int step, Things<T> things, Function<T, String> name) {
        var names = new ArrayList<String>();
        var places = new HashMap<String, Integer>();
        var known = new IdentityHashMap<T, Integer>();
        return new Box(from, size, step, Long.BYTES, names, (x, y, z) ->
            known.computeIfAbsent(things.at(x, y, z), thing -> places.computeIfAbsent(name.apply(thing), text -> {
                names.add(text);
                return names.size() - 1;
            })));
    }

    List<String> names() {
        return names;
    }

    int[] values() {
        return values;
    }

    @Override
    public String hash() {
        var hashes = names == null ? null : names.stream().mapToLong(Hash::of).toArray();
        var hash = new Hash();
        for (var value : values) {
            hash.add(hashes == null ? value : hashes[value], bytes);
        }
        return hash.toString();
    }

    /** `runs` has a value and how often it follows, in turns. */
    @Override
    public Map<String, Object> describe() {
        var runs = new ArrayList<Object>();
        for (var start = 0; start < values.length; ) {
            var end = start;
            while (end < values.length && values[end] == values[start]) {
                end++;
            }
            runs.add(names == null ? (Object) values[start] : names.get(values[start]));
            runs.add(end - start);
            start = end;
        }
        return Map.of("from", from, "size", size, "step", step, "runs", runs);
    }
}
