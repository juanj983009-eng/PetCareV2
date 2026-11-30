package com.petcare.enterprise.inventory.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface InventoryConsumptionUseCase {

    record ItemToConsume(
            UUID prescriptionId,
            UUID prescriptionItemId,
            UUID productId,
            BigDecimal quantity,
            UUID specifiedBatchId) {
        public ItemToConsume(
                UUID prescriptionItemId,
                UUID productId,
                BigDecimal quantity,
                UUID specifiedBatchId) {
            this(null, prescriptionItemId, productId, quantity, specifiedBatchId);
        }
    }

    record ConsumeConsultationStockCommand(
            UUID tenantId,
            UUID branchId,
            UUID consultationId,
            UUID actorUserId,
            UUID correlationId,
            List<ItemToConsume> items) {
    }

    record ConsumePrescriptionStockCommand(
            UUID tenantId,
            UUID branchId,
            UUID consultationId,
            UUID prescriptionId,
            UUID actorUserId,
            UUID correlationId,
            List<ItemToConsume> items) {
    }

    record DispensationMovementResult(
            UUID dispensationId,
            UUID prescriptionId,
            UUID prescriptionItemId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            String batchNumber,
            BigDecimal quantity,
            UUID movementId,
            Instant dispensedAt) {
        public DispensationMovementResult(
                UUID dispensationId,
                UUID prescriptionItemId,
                UUID branchId,
                UUID productId,
                UUID batchId,
                String batchNumber,
                BigDecimal quantity,
                UUID movementId,
                Instant dispensedAt) {
            this(dispensationId, null, prescriptionItemId, branchId, productId, batchId, batchNumber, quantity, movementId, dispensedAt);
        }
    }

    record AvailableBatchSummary(
            UUID id,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal availableQuantity,
            String status) {
    }

    record StockAvailabilitySummary(
            UUID productId,
            UUID branchId,
            String sku,
            String name,
            BigDecimal currentStock,
            boolean requiresBatch,
            List<AvailableBatchSummary> availableBatches) {
    }

    List<DispensationMovementResult> consumeForConsultation(ConsumeConsultationStockCommand command);

    List<DispensationMovementResult> consumeForPrescription(ConsumePrescriptionStockCommand command);

    StockAvailabilitySummary checkAvailability(UUID branchId, UUID productId);

    StockAvailabilitySummary checkAvailability(UUID tenantId, UUID branchId, UUID productId);

    List<AvailableBatchSummary> findAvailableBatches(UUID branchId, UUID productId);

    List<AvailableBatchSummary> findAvailableBatches(UUID tenantId, UUID branchId, UUID productId);

    void validateItemPreAvailability(UUID tenantId, UUID branchId, UUID productId, BigDecimal quantity, UUID specifiedBatchId);

    record ConsumeClinicalStockCommand(
            UUID tenantId,
            UUID branchId,
            String sourceType,
            UUID sourceId,
            UUID productId,
            BigDecimal quantity,
            UUID specifiedBatchId,
            UUID actorUserId,
            UUID correlationId) {
    }

    record ClinicalDispensationMovementResult(
            UUID dispensationId,
            String sourceType,
            UUID sourceId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal quantity,
            UUID movementId,
            Instant dispensedAt) {
    }

    List<ClinicalDispensationMovementResult> consumeForClinicalAdministration(ConsumeClinicalStockCommand command);

    record ClinicalMaterialRequest(
            UUID productId,
            BigDecimal quantity,
            UUID specifiedBatchId) {
    }

    record ConsumeClinicalBatchCommand(
            UUID tenantId,
            UUID branchId,
            String sourceType,
            UUID sourceId,
            List<ClinicalMaterialRequest> items,
            UUID actorUserId,
            UUID correlationId) {
    }

    List<ClinicalDispensationMovementResult> consumeForClinicalAdministrationBatch(ConsumeClinicalBatchCommand command);
}
