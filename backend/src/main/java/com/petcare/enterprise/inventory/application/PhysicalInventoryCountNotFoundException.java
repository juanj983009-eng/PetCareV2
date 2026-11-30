package com.petcare.enterprise.inventory.application;

public class PhysicalInventoryCountNotFoundException extends RuntimeException {
    public PhysicalInventoryCountNotFoundException() {
        super("No se encontró el conteo físico solicitado.");
    }
}
