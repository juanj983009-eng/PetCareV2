package com.petcare.enterprise.clinical.application;

public class InvalidPatientAllergyDataException extends RuntimeException {
    private final String field;

    public InvalidPatientAllergyDataException(String field, String message) {
        super(message);
        this.field = field;
    }

    public String field() {
        return field;
    }
}
