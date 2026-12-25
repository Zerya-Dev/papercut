package mpt.proxy;

enum Direction {
    TO_SERVER("c>s"),
    TO_CLIENT("s>c");

    final String label;

    Direction(String label) {
        this.label = label;
    }

    static Direction of(String label) {
        for (Direction direction : values()) {
            if (direction.label.equals(label)) {
                return direction;
            }
        }
        throw new UsageError("unknown direction " + label + ", use c>s or s>c");
    }
}
