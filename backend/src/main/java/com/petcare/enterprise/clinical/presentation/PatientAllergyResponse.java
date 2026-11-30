package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientAllergyUseCase.PatientAllergySummary;
import java.time.Instant;
import java.util.UUID;

record PatientAllergyResponse(
        UUID id,
        UUID patientId,
        String allergyType,
        String allergen,
        String reaction,
        String severity,
        String status,
        String notes,
        UUID recordedBy,
        String recordedByFullName,
        Instant recordedAt,
        UUID updatedBy,
        String updatedByFullName,
        Instant updatedAt) {

    static PatientAllergyResponse from(PatientAllergySummary summary) {
        return new PatientAllergyResponse(
                summary.id(),
                summary.patientId(),
                summary.allergyType(),
                summary.allergen(),
                summary.reaction(),
                summary.severity(),
                summary.status(),
                summary.notes(),
                summary.recordedBy(),
                summary.recordedByFullName(),
                summary.recordedAt(),
                summary.updatedBy(),
                summary.updatedByFullName(),
                summary.updatedAt());
    }
}
