package mpt.proxy;

/** Shown to the user as one line, without a stack trace. */
final class UsageError extends RuntimeException {
    UsageError(String message) {
        super(message);
    }
}
