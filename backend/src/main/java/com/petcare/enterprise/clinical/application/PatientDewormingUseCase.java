package com.petcare.enterprise.clinical.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface PatientDewormingUseCase {

    record RegisterPatientDewormingCommand(
            UUID branchId,
            UUID consultationId,
            String dewormingType,
            String productName,
            String activeIngredient,
            UUID productId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal doseQuantity,
            String doseUnit,
            String route,
            BigDecimal referenceWeightKg,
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

    record CorrectPatientDewormingCommand(
            String correctionReason,
            String dewormingType,
            String productName,
            String activeIngredient,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal doseQuantity,
            String doseUnit,
            String route,
            BigDecimal referenceWeightKg,
            Instant administeredAt,
            LocalDate nextDueDate,
            String adverseReactions,
            String notes,
            String externalSource) {
    }

    record PatientDewormingSummary(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID consultationId,
            UUID veterinarianId,
            String veterinarianFullName,
            UUID recordedBy,
            String recordedByFullName,
            String dewormingType,
            String productName,
            String activeIngredient,
            UUID productId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal doseQuantity,
            String doseUnit,
            String route,
            BigDecimal referenceWeightKg,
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

    record PatientDewormingPage(
            List<PatientDewormingSummary> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }

    PatientDewormingPage listByPatient(UUID patientId, String dewormingType, String status, int page, int size);

    PatientDewormingSummary getById(UUID patientId, UUID dewormingId);

    PatientDewormingSummary register(UUID patientId, RegisterPatientDewormingCommand command);

    PatientDewormingSummary correct(UUID patientId, UUID dewormingId, CorrectPatientDewormingCommand command);
}
