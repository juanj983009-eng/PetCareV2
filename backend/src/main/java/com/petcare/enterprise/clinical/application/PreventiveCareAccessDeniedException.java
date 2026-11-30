package com.petcare.enterprise.clinical.application;

public class PreventiveCareAccessDeniedException extends RuntimeException {
    public PreventiveCareAccessDeniedException(String message) {
        super(message);
    }
}
