package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.application.PatientAllergyUseCase.PatientAllergySummary;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PatientAllergyRepository {

    boolean patientExists(UUID tenantId, UUID patientId);

    List<PatientAllergySummary> findByPatient(UUID tenantId, UUID patientId, String statusFilter);

    Optional<PatientAllergySummary> findById(UUID tenantId, UUID patientId, UUID allergyId);

    void insert(
            UUID id,
            UUID tenantId,
            UUID patientId,
            String allergyType,
            String allergen,
            String reaction,
            String severity,
            String status,
            String notes,
            UUID recordedBy,
            Instant timestamp);

    void update(
            UUID tenantId,
            UUID patientId,
            UUID allergyId,
            String allergyType,
            String allergen,
            String reaction,
            String severity,
            String notes,
            UUID updatedBy,
            Instant updatedAt);

    void updateStatus(
            UUID tenantId,
            UUID patientId,
            UUID allergyId,
            String status,
            String notes,
            UUID updatedBy,
            Instant updatedAt);
}
