package com.petcare.enterprise.notifications.domain;

import java.time.LocalDate;

public final class PreventiveNotificationDomain {

    private PreventiveNotificationDomain() {
    }

    public enum ReminderSourceType {
        VACCINATION,
        DEWORMING,
        TREATMENT_CONTROL
    }

    public enum PreventiveControlStatus {
        VENCIDO,
        PROXIMO,
        PROGRAMADO
    }

    public enum InternalReminderStatus {
        PENDIENTE,
        VENCIDO,
        ATENDIDO,
        ANULADO
    }

    public static PreventiveControlStatus classifyDate(LocalDate dueDate, LocalDate branchToday, int upcomingWindowDays) {
        if (dueDate == null || branchToday == null) {
            return PreventiveControlStatus.PROGRAMADO;
        }
        if (dueDate.isBefore(branchToday)) {
            return PreventiveControlStatus.VENCIDO;
        }
        if (!dueDate.isAfter(branchToday.plusDays(upcomingWindowDays))) {
            return PreventiveControlStatus.PROXIMO;
        }
        return PreventiveControlStatus.PROGRAMADO;
    }

    public static String safeOperationalTitle(ReminderSourceType sourceType, String patientName) {
        String safePatient = (patientName == null || patientName.isBlank()) ? "Paciente" : patientName.trim();
        return switch (sourceType) {
            case VACCINATION -> "Refuerzo de vacunación — " + safePatient;
            case DEWORMING -> "Control de desparasitación — " + safePatient;
            case TREATMENT_CONTROL -> "Control de tratamiento — " + safePatient;
        };
    }
}
