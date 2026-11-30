package com.petcare.enterprise.clinical.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface PatientVaccinationUseCase {

    record RegisterPatientVaccinationCommand(
            UUID branchId,
            UUID consultationId,
            UUID appointmentId,
            String vaccineName,
            String manufacturer,
            UUID productId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal doseQuantity,
            String doseUnit,
            String route,
            Instant administeredAt,
            LocalDate nextDueDate,
            String adverseReactions,
            String notes,
            String originType,
            String externalSource,
            String status,
            UUID prescriptionItemId,
            boolean consumeInventory,
            BigDecimal inventoryQuantity,
            String idempotencyKey) {
    }

    record CorrectPatientVaccinationCommand(
            String correctionReason,
            String vaccineName,
            String manufacturer,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal doseQuantity,
            String doseUnit,
            String route,
            Instant administeredAt,
            LocalDate nextDueDate,
            String adverseReactions,
            String notes,
            String externalSource) {
    }

    record PatientVaccinationSummary(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID consultationId,
            UUID appointmentId,
            UUID veterinarianId,
            String veterinarianFullName,
            UUID recordedBy,
            String recordedByFullName,
            String vaccineName,
            String manufacturer,
            UUID productId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal doseQuantity,
            String doseUnit,
            String route,
            Instant administeredAt,
            LocalDate nextDueDate,
            String controlStatus,
            String adverseReactions,
            String notes,
            String originType,
            String externalSource,
            String status,
            UUID prescriptionItemId,
            boolean consumeInventory,
            boolean inventoryConsumed,
            Instant inventoryConsumedAt,
            UUID correctionOfId,
            String correctionReason,
            Instant createdAt,
            Instant updatedAt) {
    }

    record PatientVaccinationPage(
            List<PatientVaccinationSummary> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }

    record VaccinationCardSummary(
            UUID patientId,
            LocalDate generatedOn,
            long totalAdministered,
            long upcomingControls,
            long overdueControls,
            List<PatientVaccinationSummary> entries) {
    }

    PatientVaccinationPage listByPatient(UUID patientId, String status, String originType, int page, int size);

    PatientVaccinationSummary getById(UUID patientId, UUID vaccinationId);

    VaccinationCardSummary getCard(UUID patientId);

    PatientVaccinationSummary register(UUID patientId, RegisterPatientVaccinationCommand command);

    PatientVaccinationSummary correct(UUID patientId, UUID vaccinationId, CorrectPatientVaccinationCommand command);
}
