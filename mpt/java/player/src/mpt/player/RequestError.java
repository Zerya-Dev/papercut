package mpt.player;

final class RequestError extends Exception {
    private static final long serialVersionUID = 1;

    final String code;

    RequestError(String code, String message) {
        super(message);
        this.code = code;
    }

    static RequestError unsupported(String message) {
        return new RequestError("unsupported", message);
    }

    static RequestError invalid(String message) {
        return new RequestError("invalid", message);
    }
}
