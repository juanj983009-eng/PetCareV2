package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum TreatmentEvolutionStatus {
    MEJORIA,
    ESTABLE,
    SIN_CAMBIOS,
    EMPEORAMIENTO,
    REACCION_ADVERSA,
    ALTA_SUGERIDA;

    public static TreatmentEvolutionStatus fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("La evolución clínica del seguimiento es obligatoria.");
        }
        try {
            return TreatmentEvolutionStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Evolución clínica inválida: " + raw);
        }
    }
}
