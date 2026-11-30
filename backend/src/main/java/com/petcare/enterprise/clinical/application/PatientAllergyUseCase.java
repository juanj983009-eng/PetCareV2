package com.petcare.enterprise.clinical.application;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface PatientAllergyUseCase {

    record RegisterPatientAllergyCommand(
            String allergyType,
            String allergen,
            String reaction,
            String severity,
            String notes) {
    }

    record UpdatePatientAllergyCommand(
            String allergyType,
            String allergen,
            String reaction,
            String severity,
            String notes) {
    }

    record ChangePatientAllergyStatusCommand(
            String status,
            String notes) {
    }

    record PatientAllergySummary(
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
    }

    List<PatientAllergySummary> listByPatient(UUID patientId, String statusFilter);

    PatientAllergySummary getById(UUID patientId, UUID allergyId);

    PatientAllergySummary register(UUID patientId, RegisterPatientAllergyCommand command);

    PatientAllergySummary update(UUID patientId, UUID allergyId, UpdatePatientAllergyCommand command);

    PatientAllergySummary changeStatus(UUID patientId, UUID allergyId, ChangePatientAllergyStatusCommand command);
}
