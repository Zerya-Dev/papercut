package mpt.generator;

final class InvalidRequest extends Exception {
    final String code;

    InvalidRequest(String code, String message) {
        super(message);
        this.code = code;
    }

    static InvalidRequest invalid(String message) {
        return new InvalidRequest("invalid", message);
    }
}
