package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum AllergyStatus {
    ACTIVA,
    RESUELTA,
    DESCARTADA;

    public static AllergyStatus fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El estado de la alergia es obligatorio.");
        }
        try {
            return AllergyStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Estado de alergia no válido: " + raw.trim());
        }
    }

    public boolean canTransitionTo(AllergyStatus target) {
        if (target == null || target == this) {
            return false;
        }
        return switch (this) {
            case ACTIVA -> target == RESUELTA || target == DESCARTADA;
            case RESUELTA -> target == ACTIVA || target == DESCARTADA;
            case DESCARTADA -> target == ACTIVA;
        };
    }
}
