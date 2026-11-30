package com.petcare.enterprise.identity.application;

public final class SelfAccountValidationException extends RuntimeException {

    private final String field;

    public SelfAccountValidationException(String field, String message) {
        super(message);
        this.field = field;
    }

    public String field() {
        return field;
    }
}
