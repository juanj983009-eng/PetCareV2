package com.petcare.enterprise.clinical.domain;

import java.time.LocalDate;

public enum PreventiveControlStatus {
    AL_DIA,
    PROXIMO,
    VENCIDO,
    SIN_FECHA;

    public static PreventiveControlStatus evaluate(LocalDate nextDueDate, LocalDate today) {
        if (nextDueDate == null) {
            return SIN_FECHA;
        }
        if (nextDueDate.isBefore(today)) {
            return VENCIDO;
        }
        if (!nextDueDate.isAfter(today.plusDays(30))) {
            return PROXIMO;
        }
        return AL_DIA;
    }
}
