package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum ClinicalOriginType {
    CONSULTA_CLINICA,
    DIRECTA_CLINICA,
    HISTORICO_EXTERNO;

    public static ClinicalOriginType fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El origen del registro es obligatorio.");
        }
        try {
            return ClinicalOriginType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Origen clínico no válido: " + raw.trim());
        }
    }
}
