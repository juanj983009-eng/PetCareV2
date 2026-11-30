package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum ProcedureType {
    CIRUGIA(true),
    ESTERILIZACION(true),
    CURACION(false),
    ODONTOLOGIA(false),
    PROCEDIMIENTO_DIAGNOSTICO(false),
    SUTURA(false),
    OTRO(false);

    private final boolean surgical;

    ProcedureType(boolean surgical) {
        this.surgical = surgical;
    }

    public boolean isSurgical() {
        return surgical;
    }

    public static ProcedureType fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El tipo de procedimiento es obligatorio.");
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        try {
            return ProcedureType.valueOf(normalized);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Tipo de procedimiento no soportado: " + raw);
        }
    }
}
