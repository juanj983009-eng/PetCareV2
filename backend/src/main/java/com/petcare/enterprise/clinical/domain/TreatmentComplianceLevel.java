package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum TreatmentComplianceLevel {
    COMPLETO,
    PARCIAL,
    BAJO,
    NO_REPORTADO;

    public static TreatmentComplianceLevel fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            return NO_REPORTADO;
        }
        try {
            return TreatmentComplianceLevel.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Nivel de cumplimiento inválido: " + raw);
        }
    }
}
