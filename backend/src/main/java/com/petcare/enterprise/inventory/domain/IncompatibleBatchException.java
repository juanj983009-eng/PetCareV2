package com.petcare.enterprise.inventory.domain;

public class IncompatibleBatchException extends RuntimeException {
    public IncompatibleBatchException(String message) {
        super(message);
    }
}
