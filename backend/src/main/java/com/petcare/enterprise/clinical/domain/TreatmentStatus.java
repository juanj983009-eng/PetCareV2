package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum TreatmentStatus {
    PLANIFICADO,
    ACTIVO,
    SUSPENDIDO,
    FINALIZADO,
    CANCELADO;

    public static TreatmentStatus fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El estado del tratamiento es obligatorio.");
        }
        try {
            return TreatmentStatus.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Estado de tratamiento inválido: " + raw);
        }
    }

    public boolean isTerminal() {
        return this == FINALIZADO || this == CANCELADO;
    }

    public boolean allowsFollowUp() {
        return this == ACTIVO || this == SUSPENDIDO;
    }

    public boolean allowsEditableUpdate() {
        return this == PLANIFICADO || this == ACTIVO || this == SUSPENDIDO;
    }

    public boolean canTransitionTo(TreatmentStatus target) {
        if (target == null || target == this) {
            return false;
        }
        return switch (this) {
            case PLANIFICADO -> target == ACTIVO || target == CANCELADO;
            case ACTIVO -> target == SUSPENDIDO || target == FINALIZADO || target == CANCELADO;
            case SUSPENDIDO -> target == ACTIVO || target == FINALIZADO || target == CANCELADO;
            case FINALIZADO, CANCELADO -> false;
        };
    }
}
