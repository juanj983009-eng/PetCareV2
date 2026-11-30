package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum ProcedureStatus {
    PROGRAMADO,
    EN_EJECUCION,
    REALIZADO,
    CANCELADO;

    public boolean canTransitionTo(ProcedureStatus target) {
        if (target == null || target == this) {
            return false;
        }
        return switch (this) {
            case PROGRAMADO -> target == EN_EJECUCION || target == REALIZADO || target == CANCELADO;
            case EN_EJECUCION -> target == REALIZADO || target == CANCELADO;
            case REALIZADO, CANCELADO -> false;
        };
    }

    public static ProcedureStatus fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El estado del procedimiento es obligatorio.");
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        try {
            return ProcedureStatus.valueOf(normalized);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Estado de procedimiento no soportado: " + raw);
        }
    }
}
