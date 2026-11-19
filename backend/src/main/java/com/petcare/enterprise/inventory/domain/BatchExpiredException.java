package com.petcare.enterprise.inventory.domain;

public class BatchExpiredException extends RuntimeException {
    public BatchExpiredException(String message) {
        super(message);
    }
}
