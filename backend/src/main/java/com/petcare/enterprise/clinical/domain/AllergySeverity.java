package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum AllergySeverity {
    LEVE,
    MODERADA,
    SEVERA,
    DESCONOCIDA;

    public static AllergySeverity fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("La gravedad clínica es obligatoria.");
        }
        try {
            return AllergySeverity.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Gravedad clínica no válida: " + raw.trim());
        }
    }
}
