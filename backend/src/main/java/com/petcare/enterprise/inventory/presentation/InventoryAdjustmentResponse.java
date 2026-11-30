package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.AdjustmentDirection;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryAdjustmentResult;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record InventoryAdjustmentResponse(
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

    public static InventoryAdjustmentResponse from(InventoryAdjustmentResult result) {
        return new InventoryAdjustmentResponse(
                result.movementId(),
                result.branchId(),
                result.productId(),
                result.productSku(),
                result.productName(),
                result.batchId(),
                result.batchNumber(),
                result.type(),
                result.direction(),
                result.quantity(),
                result.previousStock(),
                result.newStock(),
                result.occurredAt(),
                result.reason());
    }
}
