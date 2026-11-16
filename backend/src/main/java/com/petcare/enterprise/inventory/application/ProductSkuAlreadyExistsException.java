package com.petcare.enterprise.inventory.application;

public class ProductSkuAlreadyExistsException extends RuntimeException {
    public ProductSkuAlreadyExistsException() {
        super("Ya existe un producto con ese SKU en la clínica.");
    }

    public ProductSkuAlreadyExistsException(String message) {
        super(message);
    }
}
