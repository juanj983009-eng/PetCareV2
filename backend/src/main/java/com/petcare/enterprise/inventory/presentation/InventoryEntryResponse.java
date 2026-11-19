package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryEntryResult;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

public record InventoryEntryResponse(
        UUID movementId,
        UUID tenantId,
        UUID branchId,
        UUID productId,
        String productSku,
        String productName,
        UUID batchId,
        String batchNumber,
        LocalDate expirationDate,
        BigDecimal quantity,
        BigDecimal previousStock,
        BigDecimal newCurrentStock,
        Instant occurredAt,
        String notes) {

    public static InventoryEntryResponse from(InventoryEntryResult result) {
        return new InventoryEntryResponse(
                result.movementId(),
                result.tenantId(),
                result.branchId(),
                result.productId(),
                result.productSku(),
                result.productName(),
                result.batchId(),
                result.batchNumber(),
                result.expirationDate(),
                result.quantity(),
                result.previousStock(),
                result.newCurrentStock(),
                result.occurredAt(),
                result.notes());
    }
}
