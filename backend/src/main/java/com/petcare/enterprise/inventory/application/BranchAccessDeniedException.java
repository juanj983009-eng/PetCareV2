package com.petcare.enterprise.inventory.application;

public class BranchAccessDeniedException extends RuntimeException {

    public BranchAccessDeniedException() {
        super("No cuenta con acceso a la sucursal indicada.");
    }
}
