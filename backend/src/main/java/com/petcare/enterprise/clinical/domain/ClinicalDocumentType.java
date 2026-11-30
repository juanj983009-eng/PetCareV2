package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum ClinicalDocumentType {
    LABORATORIO,
    IMAGEN,
    CERTIFICADO,
    INFORME,
    CONSENTIMIENTO,
    OTRO;

    public static ClinicalDocumentType fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El tipo de documento clínico es obligatorio.");
        }
        try {
            return ClinicalDocumentType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Tipo de documento clínico inválido: " + raw);
        }
    }
}
