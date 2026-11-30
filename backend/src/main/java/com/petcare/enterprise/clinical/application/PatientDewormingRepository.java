package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.application.PatientDewormingUseCase.PatientDewormingSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PatientDewormingRepository {

    List<PatientDewormingSummary> findByPatient(
            UUID tenantId,
            UUID patientId,
            String dewormingType,
            String status,
            int limit,
            long offset,
            LocalDate today);

    long countByPatient(UUID tenantId, UUID patientId, String dewormingType, String status);

    Optional<PatientDewormingSummary> findById(UUID tenantId, UUID patientId, UUID dewormingId, LocalDate today);

    Optional<PatientDewormingSummary> findByIdempotencyKey(UUID tenantId, String idempotencyKey, LocalDate today);

    void insert(NewDewormingRecord record);

    void markInventoryConsumed(
            UUID tenantId,
            UUID dewormingId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            Instant consumedAt);

    void markCorrected(UUID tenantId, UUID dewormingId, UUID updatedBy, Instant updatedAt);

    record NewDewormingRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            UUID veterinarianId,
            UUID recordedBy,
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
            String idempotencyKey,
            UUID correctionOfId,
            String correctionReason,
            Instant timestamp) {
    }
}
