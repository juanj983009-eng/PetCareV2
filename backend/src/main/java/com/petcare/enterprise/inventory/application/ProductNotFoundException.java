package com.petcare.enterprise.inventory.application;

public class ProductNotFoundException extends RuntimeException {
    public ProductNotFoundException() {
        super("No se encontró el producto solicitado.");
    }

    public ProductNotFoundException(String message) {
        super(message);
    }
}
