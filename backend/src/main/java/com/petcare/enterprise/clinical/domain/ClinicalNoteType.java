package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum ClinicalNoteType {
    EVOLUCION,
    POSTOPERATORIO,
    ADMINISTRATIVA;

    public static ClinicalNoteType fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El tipo de nota clínica es obligatorio.");
        }
        try {
            return ClinicalNoteType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Tipo de nota clínica inválido: " + raw);
        }
    }
}
