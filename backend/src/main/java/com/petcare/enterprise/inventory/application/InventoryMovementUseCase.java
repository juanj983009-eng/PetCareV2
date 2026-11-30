package com.petcare.enterprise.inventory.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface InventoryMovementUseCase {

    InventoryMovementPage listMovements(InventoryMovementQuery query);

    InventoryAdjustmentResult adjustStock(RegisterStockAdjustmentCommand command);

    enum AdjustmentDirection {
        INCREASE,
        DECREASE
    }

    record InventoryMovementQuery(
            UUID branchId,
            UUID productId,
            LocalDate startDate,
            LocalDate endDate,
            int page,
            int size) {
    }

    record InventoryMovementItem(
            UUID id,
            UUID branchId,
            String branchName,
            UUID productId,
            String productSku,
            String productName,
            String unitOfMeasure,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            String type,
            BigDecimal quantity,
            int sign,
            Instant occurredAt,
            String referenceType,
            UUID referenceId,
            UUID userId,
            String userFullName,
            String notes) {
    }

    record InventoryMovementPage(
            List<InventoryMovementItem> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }

    record RegisterStockAdjustmentCommand(
            UUID branchId,
            UUID productId,
            UUID batchId,
            AdjustmentDirection direction,
            BigDecimal quantity,
            String reason) {
    }

    record InventoryAdjustmentResult(
            UUID movementId,
            UUID branchId,
            UUID productId,
            String productSku,
            String productName,
            UUID batchId,
            String batchNumber,
            String type,
            AdjustmentDirection direction,
            BigDecimal quantity,
            BigDecimal previousStock,
            BigDecimal newStock,
            Instant occurredAt,
            String reason) {
    }
}
