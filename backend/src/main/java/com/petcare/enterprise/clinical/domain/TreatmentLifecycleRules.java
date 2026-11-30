package com.petcare.enterprise.clinical.domain;

import java.time.LocalDate;

public final class TreatmentLifecycleRules {

    private TreatmentLifecycleRules() {
    }

    public static TreatmentStatus resolveInitialStatus(ClinicalOriginType origin, String rawStatus) {
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO) {
            if (rawStatus == null || rawStatus.isBlank()) {
                return TreatmentStatus.FINALIZADO;
            }
            TreatmentStatus parsed = TreatmentStatus.fromRaw(rawStatus);
            if (parsed != TreatmentStatus.ACTIVO && parsed != TreatmentStatus.FINALIZADO) {
                throw new IllegalArgumentException(
                        "Un tratamiento histórico externo solo puede registrarse como ACTIVO o FINALIZADO.");
            }
            return parsed;
        }
        if (rawStatus == null || rawStatus.isBlank()) {
            return TreatmentStatus.ACTIVO;
        }
        TreatmentStatus parsed = TreatmentStatus.fromRaw(rawStatus);
        if (parsed != TreatmentStatus.PLANIFICADO && parsed != TreatmentStatus.ACTIVO) {
            throw new IllegalArgumentException(
                    "Un tratamiento nuevo solo puede iniciar en estado PLANIFICADO o ACTIVO.");
        }
        return parsed;
    }

    public static void validateDates(
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate) {
        if (startDate != null && expectedEndDate != null && expectedEndDate.isBefore(startDate)) {
            throw new IllegalArgumentException(
                    "La fecha prevista de finalización no puede ser anterior a la fecha de inicio.");
        }
        if (startDate != null && actualEndDate != null && actualEndDate.isBefore(startDate)) {
            throw new IllegalArgumentException(
                    "La fecha real de finalización no puede ser anterior a la fecha de inicio.");
        }
        if (startDate != null && nextFollowUpDate != null && nextFollowUpDate.isBefore(startDate)) {
            throw new IllegalArgumentException(
                    "La fecha de próximo control no puede ser anterior a la fecha de inicio.");
        }
    }

    public static void validateTransition(
            TreatmentStatus current,
            TreatmentStatus target,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            String reason) {
        if (current.isTerminal()) {
            throw new IllegalStateException(
                    "Un tratamiento en estado " + current.name() + " es inmutable y no puede cambiar de estado.");
        }
        if (!current.canTransitionTo(target)) {
            throw new IllegalStateException(
                    "Transición de estado inválida de " + current.name() + " a " + target.name() + ".");
        }
        boolean hasReason = reason != null && !reason.isBlank();
        if (target == TreatmentStatus.SUSPENDIDO && !hasReason) {
            throw new IllegalArgumentException("El motivo de suspensión es obligatorio.");
        }
        if (target == TreatmentStatus.CANCELADO && !hasReason) {
            throw new IllegalArgumentException("El motivo de cancelación es obligatorio.");
        }
        if (target == TreatmentStatus.FINALIZADO) {
            boolean early = expectedEndDate != null && actualEndDate != null && actualEndDate.isBefore(expectedEndDate);
            if ((early || current == TreatmentStatus.SUSPENDIDO) && !hasReason) {
                throw new IllegalArgumentException(
                        "El motivo es obligatorio al finalizar anticipadamente o desde estado SUSPENDIDO.");
            }
        }
    }
}
