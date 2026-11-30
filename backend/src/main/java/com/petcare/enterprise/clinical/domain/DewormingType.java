package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum DewormingType {
    INTERNA,
    EXTERNA,
    MIXTA,
    OTRA;

    public static DewormingType fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El tipo de desparasitación es obligatorio.");
        }
        try {
            return DewormingType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Tipo de desparasitación no válido: " + raw.trim());
        }
    }
}
