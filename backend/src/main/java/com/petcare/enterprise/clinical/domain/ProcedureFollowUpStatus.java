package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum ProcedureFollowUpStatus {
    SIN_SEGUIMIENTO,
    EN_SEGUIMIENTO,
    OBSERVACION_REQUERIDA,
    ALTA_CLINICA;

    public static ProcedureFollowUpStatus fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            return SIN_SEGUIMIENTO;
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        try {
            return ProcedureFollowUpStatus.valueOf(normalized);
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Estado de seguimiento no soportado: " + raw);
        }
    }
}
