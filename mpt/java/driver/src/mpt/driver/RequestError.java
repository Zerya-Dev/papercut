package mpt.driver;

final class RequestError extends Exception {
    final String code;

    RequestError(String code, String message) {
        super(message);
        this.code = code;
    }

    static RequestError invalid(String message) {
        return new RequestError("invalid", message);
    }

    static RequestError unsupported(String message) {
        return new RequestError("unsupported", message);
    }
}
