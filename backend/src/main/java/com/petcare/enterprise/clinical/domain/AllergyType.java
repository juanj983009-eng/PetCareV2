package com.petcare.enterprise.clinical.domain;

import java.util.Locale;

public enum AllergyType {
    MEDICAMENTO,
    ALIMENTO,
    AMBIENTAL,
    CONTACTO,
    OTRO,
    DESCONOCIDO;

    public static AllergyType fromRaw(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("El tipo de alergia es obligatorio.");
        }
        try {
            return AllergyType.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("Tipo de alergia no válido: " + raw.trim());
        }
    }
}
