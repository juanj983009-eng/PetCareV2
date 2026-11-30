package com.petcare.enterprise.clinical.application;

public class PatientAllergyNotFoundException extends RuntimeException {
    public PatientAllergyNotFoundException() {
        super("No se encontró la alergia clínica solicitada.");
    }
}
