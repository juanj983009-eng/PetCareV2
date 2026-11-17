package com.petcare.enterprise.inventory.application;

public class BranchNotFoundException extends RuntimeException {

    public BranchNotFoundException() {
        super("La sucursal solicitada no existe o no pertenece a la clínica.");
    }
}
