package com.petcare.enterprise.inventory.domain;

public class BatchRequiredException extends RuntimeException {
    public BatchRequiredException(String message) {
        super(message);
    }
}
