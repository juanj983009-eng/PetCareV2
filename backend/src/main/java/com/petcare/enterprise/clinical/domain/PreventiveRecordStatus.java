package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum PreventiveRecordStatus {
    PROGRAMADA,
    ADMINISTRADA,
    HISTORICA,
    CORREGIDA,
    ANULADA;

    public static PreventiveRecordStatus fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El estado del registro es obligatorio.");
        }
        try {
            return PreventiveRecordStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Estado preventivo no válido: " + raw.trim());
        }
    }
}
