package com.petcare.enterprise.inventory.domain;

public class InvalidInventoryQuantityException extends RuntimeException {
    public InvalidInventoryQuantityException(String message) {
        super(message);
    }
}
