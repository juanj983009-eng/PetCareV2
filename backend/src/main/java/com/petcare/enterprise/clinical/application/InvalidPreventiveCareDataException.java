package com.petcare.enterprise.clinical.application;

public class InvalidPreventiveCareDataException extends RuntimeException {
    private final String field;

    public InvalidPreventiveCareDataException(String field, String message) {
        super(message);
        this.field = field;
    }

    public String field() {
        return field;
    }
}
