package mpt.generator;

import java.util.Map;

/** What a layer has in one chunk. */
interface Values {
    String hash();

    /** The answer to `look`. */
    Map<String, Object> describe();
}
